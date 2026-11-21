// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import { AssistantCards } from "./AssistantCards";

const mocks = vi.hoisted(() => ({ info: vi.fn(), list: vi.fn() }));

vi.mock("../../lib/query", () => ({
  useSpaceQueries: () => ({
    assistants: {
      info: { queryOptions: () => ({ queryKey: ["assistants", "info"], queryFn: mocks.info }) },
      list: { queryOptions: () => ({ queryKey: ["assistants", "list"], queryFn: mocks.list }) },
    },
  }),
}));
vi.mock("../scribble/connector-mark", () => ({ ConnectorMark: () => null }));
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@althius/ui-web", async () => {
  const { createElement } = await import("react");
  return {
    Button: ({ children, onClick }: { children: ReactNode; onClick: () => void }) =>
      createElement("button", { onClick }, children),
  };
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.info.mockResolvedValue({ enabled: true, serverUrl: "https://app.example/api/mcp" });
  mocks.list.mockResolvedValue([]);
});

async function open(onPick = vi.fn()) {
  const host = document.createElement("div");
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <AssistantCards onPick={onPick} />
      </QueryClientProvider>,
    ),
  );
  return { host, root, onPick };
}

it("lists Claude, ChatGPT, Grok and Grok Bot, each with a Connect button", async () => {
  const { host, root } = await open();
  await vi.waitFor(() => expect(host.textContent).toContain("Assistants"));
  for (const name of ["Claude", "ChatGPT", "Grok", "Grok Bot"])
    expect(host.textContent).toContain(name);
  expect(host.textContent).not.toContain("MCP");
  expect(Array.from(host.querySelectorAll("button")).map((item) => item.textContent)).toEqual([
    "Connect",
    "Connect",
    "Connect",
    "Connect",
  ]);
  await act(async () => root.unmount());
});

it("opens the guide of the assistant picked", async () => {
  const { host, root, onPick } = await open();
  await vi.waitFor(() => expect(host.querySelectorAll("button")).toHaveLength(4));
  await act(async () => host.querySelectorAll("button")[2]?.click());
  expect(onPick).toHaveBeenCalledWith("grok");
  await act(async () => root.unmount());
});

it("says Connected for an assistant the space already allowed", async () => {
  mocks.list.mockResolvedValue([
    { clientId: "c1", name: "ChatGPT", connectedAt: "2026-11-01T00:00:00.000Z", lastUsedAt: null },
  ]);
  const { host, root } = await open();
  await vi.waitFor(() =>
    expect(Array.from(host.querySelectorAll("button")).map((item) => item.textContent)).toEqual([
      "Connect",
      "Connected",
      "Connect",
      "Connect",
    ]),
  );
  await act(async () => root.unmount());
});

it("shows nothing where the deployment keeps assistants off", async () => {
  mocks.info.mockResolvedValue({ enabled: false, serverUrl: "" });
  const { host, root } = await open();
  await act(async () => undefined);
  expect(host.textContent).toBe("");
  await act(async () => root.unmount());
});

it("offers Import memory on the Grok Bot card when the import is wired", async () => {
  const onImportMemory = vi.fn();
  const host = document.createElement("div");
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <AssistantCards onPick={vi.fn()} onImportMemory={onImportMemory} />
      </QueryClientProvider>,
    ),
  );
  const findImport = () =>
    Array.from(host.querySelectorAll("button")).find(
      (item) => item.textContent === "Import memory",
    );
  await vi.waitFor(() => expect(findImport()).toBeDefined());
  const button = findImport();
  await act(async () => button?.click());
  expect(onImportMemory).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
});
