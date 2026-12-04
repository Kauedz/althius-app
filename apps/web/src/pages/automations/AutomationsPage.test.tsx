// @vitest-environment jsdom

import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listSpace = vi.hoisted(() => vi.fn());
const updateRoutine = vi.hoisted(() => vi.fn());
const calendarRuns = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
}));

vi.mock("../../lib/rpc", () => ({
  rpc: {
    routines: {
      listSpace,
      update: updateRoutine,
      calendarRuns,
      testRun: vi.fn(),
      remove: vi.fn(),
    },
    bots: {
      rotateWebhookSecret: vi.fn(),
    },
  },
}));

vi.mock("../RoutineEditor", () => ({
  RoutineEditor: ({ editing }: { editing: { name: string } | null }) => (
    <div data-testid="routine-editor">{editing?.name}</div>
  ),
  draftFromRoutine: (r: unknown) => r,
  routineNeedsOneShotArm: () => false,
  routineTriggerSummary: (r: { crons: string[] }) => r.crons[0] ?? "manual",
  watchFromDraft: () => null,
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
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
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

import { AutomationsPage } from "./AutomationsPage";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  listSpace.mockReset();
  updateRoutine.mockReset();
  calendarRuns.mockReset();
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("AutomationsPage (F6)", () => {
  it("lists routines with bot, next run, last result, filters, and toggles active state", async () => {
    const items = [
      {
        id: "r1",
        botId: "b1",
        botName: "Chief",
        botColor: "blue",
        name: "Daily Digest",
        prompt: "Summary",
        crons: ["0 9 * * *"],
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
        lastRunAt: "2026-11-17T12:00:00.000Z",
        nextRunAt: "2026-11-18T12:00:00.000Z",
        createdAt: "2026-11-01T00:00:00.000Z",
        lastRunStatus: "completed",
        editable: true,
      },
      {
        id: "r2",
        botId: "b2",
        botName: "Scout",
        botColor: "green",
        name: "Night Sync",
        prompt: "Sync",
        crons: ["0 23 * * *"],
        timezone: "UTC",
        active: false,
        notify: false,
        webhookEnabled: true,
        githubEnabled: false,
        messageProvider: null,
        modelProvider: null,
        modelId: null,
        thinkingLevel: null,
        watch: null,
        watchState: null,
        lastRunAt: null,
        nextRunAt: null,
        createdAt: "2026-11-01T00:00:00.000Z",
        lastRunStatus: null,
        editable: true,
      },
    ];
    listSpace.mockResolvedValue(items);
    updateRoutine.mockResolvedValue({ ...items[0], active: false });
    calendarRuns.mockResolvedValue([
      { id: "run1", routineId: "r1", at: new Date().toISOString(), status: "failed" },
    ]);

    await act(async () => {
      root.render(<AutomationsPage />);
    });
    await flush();

    const listEl = container.querySelector('[data-testid="automations-list"]')!;
    expect(listEl.textContent).toContain("Daily Digest");
    expect(listEl.textContent).toContain("Chief");
    // The raw status reads as a human badge; rows are left-aligned list items.
    expect(listEl.textContent).toContain("Completed");
    expect(listEl.textContent).not.toContain("completed");
    expect(listEl.querySelectorAll('[data-testid="automation-row"]')).toHaveLength(2);

    // Filter to Paused -> shows Night Sync only
    const stateSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Filter by state"]',
    )!;
    await act(async () => {
      stateSelect.value = "paused";
      stateSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="automations-list"]')?.textContent).not.toContain(
      "Daily Digest",
    );
    expect(container.querySelector('[data-testid="automations-list"]')?.textContent).toContain(
      "Night Sync",
    );

    // Reset filter & switch to Calendar view
    await act(async () => {
      stateSelect.value = "all";
      stateSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const toggleSwitch = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle Daily Digest"]',
    )!;
    await act(async () => toggleSwitch.click());
    expect(updateRoutine).toHaveBeenCalledWith({ routineId: "r1", active: false });

    const calBtn = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Calendar",
    )!;
    await act(async () => calBtn.click());
    await flush();
    expect(container.querySelector('[data-testid="automations-calendar"]')).not.toBeNull();
    // Opens on this week, and asks the server for what already ran in it.
    expect(container.querySelector('[data-testid="automations-week-grid"]')?.children.length).toBe(
      7,
    );
    expect(container.querySelector("[data-today]")).not.toBeNull();
    expect(calendarRuns).toHaveBeenCalled();
    // A run that failed earlier shows with its own mark.
    expect(
      container.querySelector('[data-testid="automations-calendar-chip"][data-status="failed"]'),
    ).not.toBeNull();
    const monthBtn = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Month",
    )!;
    await act(async () => monthBtn.click());
    // A real month grid: whole weeks of day cells.
    const grid = container.querySelector('[data-testid="automations-month-grid"]');
    expect((grid?.children.length ?? 0) % 7).toBe(0);
    const dayBtn = [...container.querySelectorAll("button")].find((b) => b.textContent === "Day")!;
    await act(async () => dayBtn.click());
    expect(container.querySelector('[data-testid="automations-day-view"]')).not.toBeNull();
  });
});
