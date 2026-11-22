// @vitest-environment jsdom

import type { SpaceRoutineSummary } from "@althius/contracts";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getConfig = vi.hoisted(() => vi.fn());
const updateConfig = vi.hoisted(() => vi.fn());
const listRuns = vi.hoisted(() => vi.fn());
const rewritePrompt = vi.hoisted(() => vi.fn());
const listBots = vi.hoisted(() => vi.fn());
const createRoutine = vi.hoisted(() => vi.fn());
const updateRoutine = vi.hoisted(() => vi.fn());
const removeRoutine = vi.hoisted(() => vi.fn());

vi.mock("../../lib/rpc", () => ({
  rpc: {
    funnelTriggers: {
      config: getConfig,
      updateConfig,
      runs: listRuns,
      rewritePrompt,
    },
    bots: {
      list: listBots,
    },
    routines: {
      create: createRoutine,
      update: updateRoutine,
      remove: removeRoutine,
    },
  },
}));

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    i18n: { locale: "en" },
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((acc, part, idx) => acc + part + (values[idx] ?? ""), ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@althius/ui-web", () => ({
  Badge: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  BotAvatar: () => <span data-testid="bot-avatar" />,
  BrandPulse: () => <span data-testid="brand-pulse" />,
  Button: ({
    variant: _v,
    size: _s,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props} />
  ),
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
  DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  NativeSelect: (props: ComponentProps<"select">) => <select {...props} />,
  NativeSelectOption: (props: ComponentProps<"option">) => <option {...props} />,
  Spinner: () => <span data-testid="spinner" />,
  Switch: ({
    checked,
    onCheckedChange,
    ...props
  }: {
    checked: boolean;
    onCheckedChange: (next: boolean) => void;
    "aria-label"?: string;
    disabled?: boolean;
  }) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={props["aria-label"]}
      disabled={props.disabled}
      onClick={() => onCheckedChange(!checked)}
    />
  ),
}));

import { FunnelTriggersPanel } from "./funnel-triggers-panel";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  getConfig.mockResolvedValue({ enabled: true, autopilotSendEnabled: false });
  updateConfig.mockResolvedValue({ enabled: false, autopilotSendEnabled: false });
  listRuns.mockResolvedValue([
    {
      id: "tr-1",
      routineId: "rt-1",
      routineName: "Propose sequence on Outreach",
      botId: "bot-1",
      botName: "BDR",
      eventId: "ev-1",
      accountId: "acc-1",
      accountName: "Acme Indústria",
      accountDomain: "acme.com.br",
      eventType: "account_stage_changed",
      playbookId: "propose_sequence_on_stage",
      status: "awaiting_approval",
      generatedApproval: true,
      usedModel: false,
      approvalKind: "sequence",
      sequenceId: "seq-1",
      runId: null,
      messageId: null,
      summary: "Sequência proposta (3 passos) para Acme Indústria",
      reason: null,
      createdAt: "2026-11-22T15:00:00.000Z",
    },
  ]);
  listBots.mockResolvedValue([{ id: "bot-1", name: "BDR", color: "blue" }]);
  rewritePrompt.mockResolvedValue({
    prompt: "Quando entrar em abordagem, proponha uma cadência de 3 passos para aprovação.",
    usedModel: true,
  });
  createRoutine.mockResolvedValue({ id: "rt-new" });
  updateRoutine.mockResolvedValue({ id: "rt-1", active: false });
  removeRoutine.mockResolvedValue({ ok: true });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

const sampleRoutines: SpaceRoutineSummary[] = [
  {
    id: "rt-1",
    botId: "bot-1",
    botName: "BDR",
    botColor: "blue",
    name: "Propose sequence on Outreach",
    prompt: "Draft a personalized cadence for approval.",
    crons: [],
    timezone: "America/Sao_Paulo",
    active: true,
    notify: true,
    webhookEnabled: false,
    githubEnabled: false,
    messageProvider: null,
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    watch: null,
    watchState: null,
    funnelTrigger: {
      event: "account_stage_changed",
      playbookId: "propose_sequence_on_stage",
      action: "propose_sequence",
      filters: { stages: ["reaching_out"], requireNoLiveSequence: true },
    },
    lastRunAt: "2026-11-22T15:00:00.000Z",
    nextRunAt: null,
    createdAt: "2026-11-22T12:00:00.000Z",
    lastRunStatus: null,
    editable: true,
  },
];

describe("FunnelTriggersPanel", () => {
  it("lists active triggers, 6 templates, recent executions, and toggles space config", async () => {
    const onRoutinesChanged = vi.fn(async () => undefined);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <FunnelTriggersPanel routines={sampleRoutines} onRoutinesChanged={onRoutinesChanged} />
        </MemoryRouter>,
      );
    });
    await flush();

    expect(container.querySelectorAll('[data-testid="funnel-trigger-row"]')).toHaveLength(1);
    expect(container.querySelector('[data-testid="funnel-runs-list"]')?.textContent).toContain(
      "Acme Indústria",
    );
    expect(container.querySelector('[data-testid="funnel-runs-list"]')?.textContent).toContain(
      "Awaiting approval",
    );
    expect(container.querySelectorAll('[data-testid="funnel-templates-grid"] > div')).toHaveLength(
      6,
    );

    // Toggle space-wide funnel triggers off.
    const spaceSwitch = container.querySelector<HTMLButtonElement>(
      'button[role="switch"][aria-label="Enable funnel triggers for this space"]',
    )!;
    await act(async () => {
      spaceSwitch.click();
    });
    await flush();
    expect(updateConfig).toHaveBeenCalledWith({ enabled: false });
  });

  it("opens a template, rewrites instruction with AI helper, and creates a funnel trigger routine", async () => {
    const onRoutinesChanged = vi.fn(async () => undefined);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <FunnelTriggersPanel routines={[]} onRoutinesChanged={onRoutinesChanged} />
        </MemoryRouter>,
      );
    });
    await flush();

    const templateButtons = [
      ...container.querySelectorAll<HTMLButtonElement>(
        '[data-testid="funnel-templates-grid"] button',
      ),
    ];
    await act(async () => {
      templateButtons[1]?.click(); // signal_touch_draft
    });
    await flush();

    const dialog = container.querySelector('[role="dialog"]')!;
    expect(dialog).toBeTruthy();

    const rewriteBtn = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((btn) =>
      btn.textContent?.includes("Rewrite with AI"),
    )!;
    await act(async () => {
      rewriteBtn.click();
    });
    await flush();
    expect(rewritePrompt).toHaveBeenCalledWith(
      expect.objectContaining({ event: "signal_added", playbookId: "signal_touch_draft" }),
    );

    const saveBtn = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((btn) =>
      btn.textContent?.includes("Save trigger"),
    )!;
    await act(async () => {
      saveBtn.click();
    });
    await flush();

    expect(createRoutine).toHaveBeenCalledWith(
      expect.objectContaining({
        botId: "bot-1",
        crons: [],
        funnelTrigger: expect.objectContaining({
          event: "signal_added",
          playbookId: "signal_touch_draft",
          action: "draft_message",
        }),
      }),
    );
    expect(onRoutinesChanged).toHaveBeenCalled();
  });
});
