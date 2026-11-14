// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import { AssistantAccessPanel } from "./AssistantAccessPanel";

const mocks = vi.hoisted(() => ({ info: vi.fn(), list: vi.fn(), revoke: vi.fn() }));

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
    Button: ({
      children,
      onClick,
      disabled,
      "aria-label": label,
      "aria-pressed": pressed,
    }: {
      children: ReactNode;
      onClick: () => void;
      disabled?: boolean;
      "aria-label"?: string;
      "aria-pressed"?: boolean;
    }) =>
      createElement(
        "button",
        { onClick, disabled, "aria-label": label, "aria-pressed": pressed },
        children,
      ),
  };
});

const URL_ON_SCREEN = "https://app.example/api/mcp";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.info.mockResolvedValue({ enabled: true, serverUrl: URL_ON_SCREEN });
  mocks.list.mockResolvedValue([
    {
      clientId: "client-1",
      name: "Claude",
      connectedAt: "2026-11-01T00:00:00.000Z",
      lastUsedAt: null,
    },
  ]);
  mocks.revoke.mockResolvedValue({ ok: true });
});

async function open() {
  const host = document.createElement("div");
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <AssistantAccessPanel />
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(() => expect(host.textContent).toContain(URL_ON_SCREEN));
  return { host, root };
}

it("shows the address and three steps for the assistant that is picked", async () => {
  const { host, root } = await open();
  expect(host.querySelectorAll("ol li")).toHaveLength(3);
  expect(host.textContent).toContain(`claude mcp add --transport http althius ${URL_ON_SCREEN}`);
  const grok = Array.from(host.querySelectorAll("button")).find(
    (item) => item.textContent === "Grok",
  );
  await act(async () => grok?.click());
  expect(host.textContent).toContain("grok.com/connectors");
  expect(host.textContent).not.toContain("claude mcp add");
  expect(host.querySelectorAll("ol li")).toHaveLength(3);
  await act(async () => root.unmount());
});

it("revokes an assistant it lists", async () => {
  const { host, root } = await open();
  await vi.waitFor(() => expect(host.textContent).toContain("Claude"));
  const revoke = host.querySelector<HTMLButtonElement>('button[aria-label="Revoke Claude"]');
  expect(revoke).not.toBeNull();
  await act(async () => revoke?.click());
  expect(mocks.revoke).toHaveBeenCalledWith({ clientId: "client-1" });
  await act(async () => root.unmount());
});
