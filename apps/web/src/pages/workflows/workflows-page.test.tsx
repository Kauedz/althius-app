// @vitest-environment jsdom

import type { AutomationWorkflow } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  bots: { list: vi.fn(async () => [{ id: "bot-1", name: "Orbe", color: "#52525B" }]) },
  automations: {
    list: vi.fn<() => Promise<AutomationWorkflow[]>>(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(async () => ({ deleted: true })),
    duplicate: vi.fn(),
    run: vi.fn(),
    cancelRun: vi.fn(async () => ({ cancelled: true })),
    listRuns: vi.fn(async () => []),
    subscribeRun: vi.fn(async () => (async function* () {})()),
  },
}));

vi.mock("../../lib/rpc", () => ({
  rpc: api,
}));

vi.mock("@lingui/react/macro", () => {
  const translate = (parts: unknown, ...values: unknown[]) => {
    if (typeof parts === "string") return parts;
    const strings = parts as TemplateStringsArray;
    return strings.reduce(
      (text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`,
      "",
    );
  };
  return {
    useLingui: () => ({ t: translate, i18n: { locale: "pt-BR" } }),
    Trans: ({ children }: { children?: ReactNode }) => children ?? null,
  };
});

import { WorkflowsPage } from "./workflows-page";

const now = "2026-12-02T12:00:00.000Z";

function sampleWorkflow(overrides: Partial<AutomationWorkflow> = {}): AutomationWorkflow {
  return {
    id: "wf-1",
    spaceId: "space-1",
    name: "Monitor de preço",
    description: "Verifica sinais e alerta",
    folder: null,
    defaultBotId: "bot-1",
    active: true,
    graph: {
      version: 1,
      nodes: [
        {
          id: "trig-1",
          kind: "trigger",
          x: 60,
          y: 120,
          config: { triggerKind: "schedule", cron: "0 9 * * *", frequency: "daily", time: "09:00" },
        },
        {
          id: "agent-1",
          kind: "agent",
          x: 420,
          y: 220,
          config: { botId: "bot-1", task: "Verificar sinais" },
        },
      ],
      edges: [{ id: "e1", from: "trig-1", to: "agent-1", portType: "text" }],
    },
    version: 1,
    crons: ["0 9 * * *"],
    timezone: "America/Sao_Paulo",
    nextRunAt: "2026-12-03T12:00:00.000Z",
    triggerKinds: ["schedule"],
    webhookConfigured: false,
    createdByUserId: "u-1",
    lastRunAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

let container: HTMLDivElement;
let root: Root;

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("WorkflowsPage (/app/automacoes)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows 3 starter templates when empty and creates a workflow into the Canvas", async () => {
    api.automations.list.mockResolvedValue([]);
    api.automations.create.mockResolvedValue(sampleWorkflow({ name: "IA de voz no WhatsApp" }));

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/app/automacoes"]}>
          <WorkflowsPage />
        </MemoryRouter>,
      );
    });
    await settle();

    expect(container.textContent).toContain("Build your first automation");
    expect(container.textContent).toContain("IA de voz no WhatsApp");

    const buttons = [...container.querySelectorAll("button")];
    const voiceTemplateBtn = buttons.find((b) => b.textContent?.includes("IA de voz no WhatsApp"));
    expect(voiceTemplateBtn).toBeDefined();
    await act(async () => {
      voiceTemplateBtn?.click();
    });
    await settle();

    expect(api.automations.create).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="workflow-canvas-shell"]')).not.toBeNull();
  });

  it("renders nodes in the Canvas, switches to List and Calendar views, and triggers Run workflow", async () => {
    api.automations.list.mockResolvedValue([sampleWorkflow()]);
    api.automations.run.mockResolvedValue({
      id: "run-1",
      spaceId: "space-1",
      workflowId: "wf-1",
      triggerNodeId: "trig-1",
      triggerType: "schedule",
      startedFromNodeId: null,
      status: "running",
      approvalId: null,
      totalCostMicros: 0,
      error: null,
      startedAt: now,
      finishedAt: null,
      createdAt: now,
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/app/automacoes"]}>
          <WorkflowsPage />
        </MemoryRouter>,
      );
    });
    await settle();

    expect(container.querySelector('[data-testid="workflow-node-trig-1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="workflow-node-agent-1"]')).not.toBeNull();

    // Trigger Run workflow
    const runBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Run workflow"),
    );
    expect(runBtn).toBeDefined();
    await act(async () => {
      runBtn?.click();
    });
    await settle();
    expect(api.automations.run).toHaveBeenCalledWith({ workflowId: "wf-1" });

    // Switch to List view
    const listBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("List"),
    );
    await act(async () => {
      listBtn?.click();
    });
    expect(container.textContent).toContain("Monitor de preço");
    expect(container.textContent).toContain("Orbe");

    // Switch to Calendar view
    const calBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Calendar"),
    );
    await act(async () => {
      calBtn?.click();
    });
    expect(
      container.querySelectorAll('[data-testid="automations-calendar-chip"]').length,
    ).toBeGreaterThan(0);
  });
});
