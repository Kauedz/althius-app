// @vitest-environment jsdom

import type { Bot } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { act, cloneElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";

const rpcMock = vi.hoisted(() => ({
  autoReview: { get: vi.fn(), set: vi.fn() },
  models: { credentials: vi.fn(), list: vi.fn() },
  me: vi.fn(),
}));
vi.mock("../../lib/rpc", () => ({
  rpc: rpcMock,
  rpcForSpace: () => rpcMock,
  createSpaceRpc: () => rpcMock,
  selectedSpaceId: () => null,
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) => String.raw(parts, ...values);
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});
vi.mock("../../lib/model-catalog", () => ({
  thinkingLevelLabel: (level: string) => `${level[0]?.toUpperCase()}${level.slice(1)}`,
  thinkingOptionsFor: () => ({ options: ["low", "medium", "high"], defaultLevel: "medium" }),
}));
vi.mock("@althius/ui-web", async () => {
  const { createContext, useContext } = await import("react");
  const Radio = createContext<(value: string) => void>(() => undefined);
  return {
    Button: ({
      variant: _variant,
      size: _size,
      ...props
    }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
      <button type="button" {...props} />
    ),
    DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuTrigger: ({ render, children }: { render: ReactElement; children: ReactNode }) =>
      cloneElement(render, {}, children),
    DropdownMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropdownMenuRadioGroup: ({
      onValueChange,
      children,
    }: {
      value: string;
      onValueChange: (value: string) => void;
      children: ReactNode;
    }) => <Radio.Provider value={onValueChange}>{children}</Radio.Provider>,
    DropdownMenuRadioItem: ({ value, children }: { value: string; children: ReactNode }) => {
      const choose = useContext(Radio);
      return (
        <button type="button" data-value={value} onClick={() => choose(value)}>
          {children}
        </button>
      );
    },
  };
});

import { ComposerBotControls } from "./composer-controls";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bot = { id: "bot-1", modelProvider: null, modelId: null, thinkingLevel: null } as Bot;
const review = { mode: "ask", enabled: false, skipApprovals: false, checkerAvailable: true };

beforeEach(() => {
  vi.resetAllMocks();
  rpcMock.autoReview.get.mockResolvedValue(review);
  rpcMock.models.credentials.mockResolvedValue([]);
  rpcMock.models.list.mockResolvedValue([]);
  rpcMock.me.mockResolvedValue({ defaultProvider: null, defaultModel: null });
});

async function show(onSaveBot = vi.fn(async () => undefined), current: Bot = bot) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ComposerBotControls bot={current} onSaveBot={onSaveBot} />
      </QueryClientProvider>,
    );
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return { container, onSaveBot, unmount: () => act(async () => root.unmount()) };
}

const choose = (container: HTMLElement, value: string) =>
  act(async () => {
    container.querySelector<HTMLButtonElement>(`button[data-value="${value}"]`)?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

it("shows how actions are approved and how hard the bot thinks", async () => {
  const { container, unmount } = await show();
  expect(container.querySelector('button[aria-label="Approvals: Ask"]')).not.toBeNull();
  expect(container.querySelector('button[aria-label="Thinking: Medium"]')).not.toBeNull();
  await unmount();
});

it("changes the approval mode the way Settings does, without naming a scope", async () => {
  rpcMock.autoReview.set.mockResolvedValue({ ...review, mode: "never" });
  const { container, unmount } = await show();
  await choose(container, "never");
  expect(rpcMock.autoReview.set).toHaveBeenCalledWith({ mode: "never" });
  await unmount();
});

it("saves the thinking level on the bot, and a default as no level", async () => {
  const { container, onSaveBot, unmount } = await show();
  await choose(container, "high");
  expect(onSaveBot).toHaveBeenLastCalledWith({ thinkingLevel: "high" });
  await choose(container, "");
  expect(onSaveBot).toHaveBeenLastCalledWith({ thinkingLevel: null });
  await unmount();
});

it("leaves Auto out until an approval model exists", async () => {
  rpcMock.autoReview.get.mockResolvedValue({ ...review, checkerAvailable: false });
  const { container, unmount } = await show();
  expect(container.querySelector('button[data-value="auto"]')).toBeNull();
  expect(container.querySelector('button[data-value="ask"]')).not.toBeNull();
  await unmount();
});
