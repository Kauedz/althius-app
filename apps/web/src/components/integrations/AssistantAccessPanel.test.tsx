// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import type { AssistantId } from "../../lib/assistant-guide";
import { AssistantAccessPanel } from "./AssistantAccessPanel";

const mocks = vi.hoisted(() => ({ info: vi.fn(), list: vi.fn(), revoke: vi.fn(), open: vi.fn() }));

vi.mock("../../lib/rpc", () => ({ rpc: { assistants: { revoke: mocks.revoke } } }));
vi.mock("../../lib/query", () => ({
  useSpaceQueries: () => ({
    assistants: {
      info: { queryOptions: () => ({ queryKey: ["assistants", "info"], queryFn: mocks.info }) },
      list: {
        queryOptions: () => ({ queryKey: ["assistants", "list"], queryFn: mocks.list }),
        key: () => ["assistants", "list"],
      },
    },
  }),
}));
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) =>
      parts.reduce((text, part, i) => text + (i ? String(values[i - 1]) : "") + part, ""),
  }),
}));
vi.mock("@althius/ui-web", async () => {
  const { createElement } = await import("react");
  return {
    BrandPulse: () => createElement("span", null, "…"),
    Spinner: () => createElement("span", null, "…"),
    Button: ({
      children,
      onClick,
      disabled,
      "aria-label": label,
    }: {
      children: ReactNode;
      onClick: () => void;
      disabled?: boolean;
      "aria-label"?: string;
    }) => createElement("button", { onClick, disabled, "aria-label": label }, children),
  };
});

const PUBLIC_URL = "https://app.example/api/mcp";
const claude = {
  clientId: "client-1",
  name: "Claude",
  connectedAt: "2026-11-01T00:00:00.000Z",
  lastUsedAt: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("open", mocks.open);
  mocks.info.mockResolvedValue({ enabled: true, serverUrl: PUBLIC_URL });
  mocks.list.mockResolvedValue([]);
  mocks.revoke.mockResolvedValue({ ok: true });
});

async function open(assistant: AssistantId = "claude") {
  const host = document.createElement("div");
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <AssistantAccessPanel assistant={assistant} />
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(() => expect(host.querySelector("code")?.textContent).toMatch(/^http/));
  return { host, root, client };
}

const button = (host: HTMLElement, text: string) =>
  Array.from(host.querySelectorAll("button")).find((item) => item.textContent?.includes(text));

it("walks through four steps, each with one thing to do", async () => {
  const { host, root } = await open("claude");
  expect(host.querySelectorAll("ol > li")).toHaveLength(4);
  expect(button(host, "Copy address")).toBeDefined();
  expect(host.textContent).toContain("Choose Add custom connector");
  expect(host.textContent).toContain("Sign in with your Althius account and choose the space.");
  expect(host.textContent).toContain(
    "Reads your accounts, notes, searches and credits. Changes nothing.",
  );
  await act(async () => root.unmount());
});

it("opens the assistant's own page in a new tab", async () => {
  const { host, root } = await open("claude");
  await act(async () => button(host, "Open Claude")?.click());
  expect(mocks.open).toHaveBeenCalledWith(
    "https://claude.ai/customize/connectors",
    "_blank",
    "noopener,noreferrer",
  );
  await act(async () => root.unmount());
});

it("words the third step for the assistant picked", async () => {
  const chatgpt = await open("chatgpt");
  expect(chatgpt.host.textContent).toContain("Choose Add custom MCP server");
  await act(async () => chatgpt.root.unmount());
  const grok = await open("grok");
  expect(grok.host.textContent).toContain("Choose New Connector, then Custom");
  await act(async () => grok.root.unmount());
});

it("warns when the address only works on this computer, and keeps the steps", async () => {
  mocks.info.mockResolvedValue({ enabled: true, serverUrl: "http://127.0.0.1:3100/api/mcp" });
  const { host, root } = await open("claude");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    "This address only works on this computer.",
  );
  expect(host.querySelectorAll("ol > li")).toHaveLength(4);
  await act(async () => root.unmount());
});

it("does not warn about a public address", async () => {
  const { host, root } = await open("claude");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  await act(async () => root.unmount());
});

it("waits, then says connected when a new assistant appears in the list", async () => {
  const { host, root, client } = await open("claude");
  expect(host.textContent).toContain("Waiting for you to connect…");
  expect(host.textContent).not.toContain("Connected");

  mocks.list.mockResolvedValue([claude]);
  await act(async () => {
    await client.invalidateQueries({ queryKey: ["assistants", "list"] });
  });
  await vi.waitFor(() => expect(host.textContent).toContain("Connected"));
  expect(host.textContent).not.toContain("Waiting for you to connect…");
  await act(async () => root.unmount());
});

it("does not count an assistant that was already allowed when the guide opened", async () => {
  mocks.list.mockResolvedValue([claude]);
  const { host, root } = await open("claude");
  await vi.waitFor(() =>
    expect(host.querySelector('[data-testid="assistant-access-list"]')).not.toBeNull(),
  );
  expect(host.textContent).toContain("Waiting for you to connect…");
  await act(async () => root.unmount());
});

it("revokes an assistant it lists", async () => {
  mocks.list.mockResolvedValue([claude]);
  const { host, root } = await open("claude");
  await vi.waitFor(() =>
    expect(host.querySelector('button[aria-label="Revoke Claude"]')).not.toBeNull(),
  );
  await act(async () =>
    host.querySelector<HTMLButtonElement>('button[aria-label="Revoke Claude"]')?.click(),
  );
  expect(mocks.revoke).toHaveBeenCalledWith({ clientId: "client-1" });
  await act(async () => root.unmount());
});

it("keeps the command line under Advanced, for Claude only", async () => {
  const claudeView = await open("claude");
  const details = claudeView.host.querySelector("details");
  expect(details?.textContent).toContain(`claude mcp add --transport http althius ${PUBLIC_URL}`);
  expect(details?.open).toBe(false);
  await act(async () => claudeView.root.unmount());
  const grokView = await open("grok");
  expect(grokView.host.querySelector("details")).toBeNull();
  await act(async () => grokView.root.unmount());
});

it("says so when the connection list cannot load, instead of waiting forever", async () => {
  mocks.list.mockRejectedValue(new Error("offline"));
  const host = document.createElement("div");
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <AssistantAccessPanel assistant="grok" />
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toBeTruthy());
  await act(async () => root.unmount());
});
