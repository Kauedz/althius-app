// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openModuleCopilot, setCopilotScreenContext } from "../../lib/copilot-context";

const mockRpc = vi.hoisted(() => ({
  bots: {
    list: vi.fn(async () => [
      {
        id: "bot-orbe",
        name: "Orbe",
        color: "#52525B",
        avatar: null,
        spawnKey: "onboarding:first",
        archivedAt: null,
      },
    ]),
  },
  threads: {
    get: vi.fn(async () => ({
      threadId: "thread-1",
      cursor: 1,
      messages: [
        {
          id: "msg-1",
          threadId: "thread-1",
          seq: 1,
          role: "bot",
          blocks: [{ kind: "text", text: "Olá! Como posso ajudar nesta tela?" }],
          createdAt: "2026-12-02T10:00:00.000Z",
        },
      ],
      activeRuns: [],
      run: null,
    })),
    subscribe: vi.fn(async () => (async function* () {})()),
    send: vi.fn(async () => ({ seq: 2, messageId: "msg-2", runId: "run-1", taskId: "task-1" })),
    stop: vi.fn(async () => ({ ok: true as const })),
  },
}));

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

vi.mock("../../lib/space-rpc", () => ({
  useSpaceRpc: () => mockRpc,
}));

vi.mock("@althius/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: string }) => <div>{children}</div>,
}));

import { CopilotDrawer } from "./copilot-drawer";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = vi.fn();
  }
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
  setCopilotScreenContext(null);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setCopilotScreenContext(null);
});

describe("CopilotDrawer", () => {
  it("stays hidden on help and renders the floating trigger on operational modules", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/app/ajuda"]}>
          <CopilotDrawer module="help" />
        </MemoryRouter>,
      );
    });
    expect(document.querySelector('[data-testid="module-copilot-trigger"]')).toBeNull();

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/app/automacoes"]}>
          <CopilotDrawer module="automations" />
        </MemoryRouter>,
      );
    });
    const trigger = document.querySelector<HTMLButtonElement>(
      '[data-testid="module-copilot-trigger"]',
    );
    expect(trigger).not.toBeNull();
    expect(trigger?.textContent).toContain("Orbe");
  });

  it("opens inline, shows module quick actions, and sends uiContext + screen summary", async () => {
    setCopilotScreenContext({
      entityId: "acc-42",
      entityName: "Acme Industrial",
      summary: "Open account: Acme Industrial, stage: prospect, 3 signals.",
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/app/contas/acc-42"]}>
          <CopilotDrawer module="accounts" itemId="acc-42" />
        </MemoryRouter>,
      );
    });

    const trigger = document.querySelector<HTMLButtonElement>(
      '[data-testid="module-copilot-trigger"]',
    );
    await act(async () => {
      trigger?.click();
    });

    const drawer = document.querySelector('[data-testid="module-copilot-drawer"]');
    expect(drawer).not.toBeNull();
    expect(drawer?.textContent).toContain("Accounts · Acme Industrial");
    expect(drawer?.textContent).toContain("Research decision-makers");

    const quickButton = Array.from(drawer?.querySelectorAll("button") ?? []).find((btn) =>
      btn.textContent?.includes("Research decision-makers"),
    );
    expect(quickButton).toBeDefined();

    await act(async () => {
      quickButton?.click();
    });

    expect(mockRpc.threads.send).toHaveBeenCalledTimes(1);
    expect(mockRpc.threads.send).toHaveBeenCalledWith(
      expect.objectContaining({
        botId: "bot-orbe",
        uiContext: expect.objectContaining({
          pathname: "/app/contas/acc-42",
          activeModule: "accounts",
          selectedAccountId: "acc-42",
          selectedAccountName: "Acme Industrial",
        }),
        agentContext: expect.stringContaining("Acme Industrial"),
      }),
    );
  });

  it("opens and auto-sends when triggered via openModuleCopilot", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/app/memoria"]}>
          <CopilotDrawer module="memory" />
        </MemoryRouter>,
      );
    });

    await act(async () => {
      openModuleCopilot({ prompt: "Preencher meu ICP agora", autoSend: true });
    });

    expect(mockRpc.threads.send).toHaveBeenCalledWith(
      expect.objectContaining({
        botId: "bot-orbe",
        text: "Preencher meu ICP agora",
        uiContext: expect.objectContaining({ activeModule: "memory" }),
      }),
    );
  });
});
