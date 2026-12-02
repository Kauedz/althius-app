// @vitest-environment jsdom

import type { Routine } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});
vi.mock("@lingui/core/macro", () => ({
  t: (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, ""),
}));
vi.mock("../lib/rpc", () => ({
  rpc: {
    models: {
      credentials: vi.fn(async () => []),
      list: vi.fn(async () => []),
    },
    routines: {
      runs: vi.fn(async () => []),
    },
  },
}));
vi.mock("./RoutineRunHistory", () => ({
  RoutineRunHistory: () => null,
}));

import { emptyRoutineDraft, RoutineEditor } from "./RoutineEditor";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const savedRoutine: Routine = {
  id: "rt-1",
  botId: "bot-1",
  name: "Lead recebido",
  prompt: "Qualifique o lead recebido",
  crons: [],
  timezone: "America/Sao_Paulo",
  active: true,
  notify: true,
  webhookEnabled: true,
  githubEnabled: false,
  messageProvider: null,
  modelProvider: null,
  modelId: null,
  thinkingLevel: null,
  watch: null,
  watchState: null,
  funnelTrigger: null,
  lastRunAt: null,
  nextRunAt: null,
  createdAt: "2026-12-02T12:00:00Z",
};

describe("RoutineEditor Webhook & GitHub triggers", () => {
  it("shows full copyable URL, secret key, and auth header for a saved webhook", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    await act(async () => {
      root.render(
        <RoutineEditor
          draft={{ ...emptyRoutineDraft(), name: "Lead recebido", webhookEnabled: true }}
          onChange={vi.fn()}
          editing={savedRoutine}
          timezone="America/Sao_Paulo"
          webhook={{ path: "/api/webhooks/rt-1", secret: "whsec_demo123", configured: true }}
          githubPath="/api/webhooks/github/bot-1"
          messageProviders={[]}
          saving={false}
          running={false}
          error={null}
          onBack={vi.fn()}
          onClose={vi.fn()}
          onSave={vi.fn()}
          onTestRun={vi.fn()}
          onDelete={vi.fn()}
          onEnsureWebhook={vi.fn(async () => undefined)}
        />,
      );
    });

    const urlBox = container.querySelector('[data-testid="routine-webhook-url"]');
    expect(urlBox?.textContent).toBe(`${window.location.origin}/api/webhooks/rt-1`);
    expect(container.querySelector('[data-testid="routine-webhook-secret"]')?.textContent).toBe(
      "whsec_demo123",
    );
    expect(container.querySelector('[data-testid="routine-webhook-header"]')?.textContent).toBe(
      "Authorization: Bearer whsec_demo123",
    );

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="routine-webhook-url-copy"]')
        ?.click();
    });
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/api/webhooks/rt-1`);
  });

  it("shows a single clear save note before saving a webhook and GitHub instructions for GitHub events", async () => {
    await act(async () => {
      root.render(
        <RoutineEditor
          draft={{
            ...emptyRoutineDraft(),
            webhookEnabled: true,
            githubEnabled: true,
          }}
          onChange={vi.fn()}
          editing={null}
          timezone="America/Sao_Paulo"
          webhook={{ path: "", secret: null, configured: false }}
          githubPath="/api/webhooks/github/bot-1"
          messageProviders={[]}
          saving={false}
          running={false}
          error={null}
          onBack={vi.fn()}
          onClose={vi.fn()}
          onSave={vi.fn()}
          onTestRun={vi.fn()}
          onDelete={vi.fn()}
          onEnsureWebhook={vi.fn(async () => undefined)}
        />,
      );
    });

    expect(
      container.querySelector('[data-testid="routine-webhook-pending-note"]')?.textContent,
    ).toContain("Save this routine to generate the webhook URL and secret key.");
    expect(container.querySelector('[data-testid="routine-github-url"]')?.textContent).toBe(
      `${window.location.origin}/api/webhooks/github/bot-1`,
    );
    expect(container.textContent).toContain("Settings → Webhooks → Add webhook");
  });
});
