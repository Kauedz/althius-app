// @vitest-environment jsdom

import type { AgentImportPlan, LocalAiAppDetection } from "@althius/contracts";
import { GROK_BOT_PROMPT_EN, GROK_BOT_PROMPT_PT } from "@althius/core";
import { i18n } from "@lingui/core";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const flagState = {
  grok: false,
  localApps: false,
};

vi.mock("../../lib/bootstrap", () => ({
  getGrokBotImportEnabled: () => flagState.grok,
  subscribeGrokBotImportEnabled: () => () => undefined,
  getAgentImportLocalAppsEnabled: () => flagState.localApps,
  subscribeAgentImportLocalAppsEnabled: () => () => undefined,
}));

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    useLingui: () => ({ t, i18n }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});

const importPreview = vi.fn();
const importCreate = vi.fn();
vi.mock("../../lib/rpc", () => ({
  rpc: {
    bots: {
      importPreview: (input: unknown) => importPreview(input),
      importCreate: (input: unknown) => importCreate(input),
    },
  },
}));

import { AgentImportForm } from "./agent-import";

const grokPlan: AgentImportPlan = {
  source: "grok",
  suggestedName: "Prospector",
  suggestedDescription: "Outreach",
  instructions: [
    {
      id: "grok:instructions:0",
      title: "Instructions",
      content: "Qualify B2B leads.",
      role: "persona",
      stock: false,
      mentions: [],
    },
  ],
  memory: [],
  skills: [],
  model: null,
  mcpServers: [],
  routines: [],
  apiKeys: [],
  skipped: [{ path: "apps/secret", reason: "credential_removed" }],
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function renderForm() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<AgentImportForm onClose={() => undefined} onCreated={() => undefined} />);
  });
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("AgentImportForm Grok Bot + Electron local apps", () => {
  beforeEach(() => {
    flagState.grok = false;
    flagState.localApps = false;
    importPreview.mockReset();
    importCreate.mockReset();
    i18n.load("en", {});
    i18n.load("pt-BR", {});
    i18n.activate("en");
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    delete (window as unknown as Record<string, unknown>).althiusDesktop;
    window.matchMedia ??= (() => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });

  afterEach(async () => {
    await act(async () => {
      root?.unmount();
    });
    container?.remove();
    root = null;
    container = null;
    delete (window as unknown as Record<string, unknown>).althiusDesktop;
  });

  it("hides Grok Bot and local apps UI when flags are disabled", async () => {
    await renderForm();
    expect(container!.querySelector('[data-testid="agent-import-copy-grok"]')).toBeNull();
    expect(container!.querySelector('[data-testid="agent-import-local-apps"]')).toBeNull();
    expect(
      container!.querySelector<HTMLInputElement>('[data-testid="agent-import-document"]')?.accept,
    ).toBe(".md,text/markdown");
  });

  it("copies locale prompt and sends grok-bot-export.json when Grok flag is enabled", async () => {
    flagState.grok = true;
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    importPreview.mockResolvedValue(grokPlan);

    i18n.activate("pt-BR");
    await renderForm();

    const copyBtn = container!.querySelector<HTMLButtonElement>(
      '[data-testid="agent-import-copy-grok"]',
    );
    expect(copyBtn).not.toBeNull();
    expect(
      container!.querySelector<HTMLInputElement>('[data-testid="agent-import-document"]')?.accept,
    ).toContain(".json");

    await act(async () => {
      copyBtn!.click();
    });
    expect(writeText).toHaveBeenCalledWith(GROK_BOT_PROMPT_PT);

    i18n.activate("en");
    await act(async () => {
      copyBtn!.click();
    });
    expect(writeText).toHaveBeenLastCalledWith(GROK_BOT_PROMPT_EN);

    const textarea = container!.querySelector("textarea")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(
        textarea,
        JSON.stringify({
          format: "grok-bot-export",
          version: 1,
          bots: [{ name: "Prospector", instructions: "Qualify B2B leads." }],
        }),
      );
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const continueBtn = [...container!.querySelectorAll("button")].find(
      (btn) => btn.textContent?.trim() === "Continue",
    )!;
    await act(async () => {
      continueBtn.click();
    });

    expect(importPreview).toHaveBeenCalledTimes(1);
    expect(importPreview.mock.calls[0]?.[0].files[0].path).toBe("grok-bot-export.json");
  });

  it("hides local apps on web even when enabled, and scans names-only on desktop", async () => {
    flagState.localApps = true;
    await renderForm();
    expect(container!.querySelector('[data-testid="agent-import-local-apps"]')).toBeNull();

    await act(async () => {
      root?.unmount();
    });
    container?.remove();

    const detected: LocalAiAppDetection[] = [
      { id: "claude-code", label: "Claude Code", folderName: ".claude" },
    ];
    const scanApps = vi.fn().mockResolvedValue(detected);
    const readAppFiles = vi
      .fn()
      .mockResolvedValue([{ path: "CLAUDE.md", content: "Always keep replies concise." }]);
    importPreview.mockResolvedValue(grokPlan);

    (window as unknown as Record<string, unknown>).althiusDesktop = {
      platform: "win32",
      agentImport: { scanApps, readAppFiles },
    };

    await renderForm();
    await flush();

    expect(scanApps).toHaveBeenCalledTimes(1);
    expect(readAppFiles).not.toHaveBeenCalled();

    const appBtn = container!.querySelector<HTMLButtonElement>(
      '[data-testid="agent-import-local-app-claude-code"]',
    );
    expect(appBtn).not.toBeNull();

    await act(async () => {
      appBtn!.click();
    });

    expect(readAppFiles).toHaveBeenCalledWith("claude-code");
    expect(importPreview).toHaveBeenCalledTimes(1);
    expect(importPreview.mock.calls[0]?.[0].files[0].path).toBe("agent.md");
  });
});
