// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import { CuratedMcpCards } from "./CuratedMcpCards";

const mocks = vi.hoisted(() => ({ servers: vi.fn(), connect: vi.fn() }));

vi.mock("../../lib/query", () => ({
  useSpaceQueries: () => ({
    mcp: {
      servers: {
        key: () => ["mcp", "servers"],
        list: {
          queryOptions: () => ({ queryKey: ["mcp", "servers", "list"], queryFn: mocks.servers }),
        },
      },
      assignments: { key: () => ["mcp", "assignments"] },
    },
  }),
}));
vi.mock("../../lib/mcp-connect", () => ({ connectRemoteMcpServer: mocks.connect }));
vi.mock("../scribble/connector-mark", () => ({ ConnectorMark: () => null }));
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({ t: (strings: TemplateStringsArray) => strings[0] }),
}));
vi.mock("@althius/ui-web", async () => {
  const { createElement } = await import("react");
  return {
    Button: ({
      children,
      onClick,
      disabled,
    }: {
      children: ReactNode;
      onClick: () => void;
      disabled?: boolean;
    }) => createElement("button", { onClick, disabled }, children),
  };
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.servers.mockResolvedValue([]);
  mocks.connect.mockResolvedValue("connected");
});

async function open(botId?: string) {
  const host = document.createElement("div");
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <CuratedMcpCards botId={botId} />
      </QueryClientProvider>,
    ),
  );
  return { host, root };
}

it("lists Higgsfield with a Connect button", async () => {
  const { host, root } = await open();
  expect(host.textContent).toContain("Higgsfield");
  expect(host.querySelector("button")?.textContent).toBe("Connect");
  await act(async () => root.unmount());
});

it("connects the official address for the bot in use", async () => {
  const { host, root } = await open("bot-1");
  await act(async () => host.querySelector("button")?.click());
  expect(mocks.connect).toHaveBeenCalledWith({
    name: "Higgsfield",
    url: "https://mcp.higgsfield.ai/mcp",
    botId: "bot-1",
  });
  await act(async () => root.unmount());
});

it("says Connected once that server answers, and no longer offers it", async () => {
  mocks.servers.mockResolvedValue([
    {
      endpoint: "https://mcp.higgsfield.ai/mcp",
      oauthStatus: "connected",
      health: { status: "ok" },
    },
  ]);
  const { host, root } = await open();
  await vi.waitFor(() => expect(host.querySelector("button")?.textContent).toBe("Connected"));
  expect(host.querySelector("button")?.disabled).toBe(true);
  await act(async () => root.unmount());
});

it("shows a failed sign-in without leaving the card stuck", async () => {
  mocks.connect.mockRejectedValue(new Error("boom"));
  const { host, root } = await open();
  await act(async () => host.querySelector("button")?.click());
  await vi.waitFor(() => expect(host.querySelector("[role=alert]")).not.toBeNull());
  expect(host.querySelector("button")?.disabled).toBe(false);
  await act(async () => root.unmount());
});
