// @vitest-environment jsdom

import type { Sequence } from "@althius/contracts";
import { DEFAULT_SCHEDULE } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { pendingEntries, SequenceAgenda } from "./sequence-agenda";

const step = (order: number, over: Partial<Sequence["steps"][number]> = {}) => ({
  id: `st-${order}`,
  order,
  channel: "whatsapp" as const,
  linkedinKind: "message" as const,
  contactId: null,
  delayDays: 0,
  title: `Passo ${order}`,
  subject: null,
  body: "Oi",
  status: "pending" as const,
  sentAt: null,
  scheduledAt: null,
  waitReason: null,
  waitDetail: null,
  ...over,
});

const sequence = (id: string, over: Partial<Sequence> = {}): Sequence => ({
  id,
  accountId: "acc-1",
  accountName: "Acme",
  accountDomain: null,
  name: `Sequência ${id}`,
  status: "active",
  pauseReason: null,
  endedBy: null,
  approvedAt: "2026-11-06T12:00:00.000Z",
  nextStep: null,
  createdByName: null,
  createdAt: "2026-11-06T00:00:00.000Z",
  schedule: DEFAULT_SCHEDULE,
  steps: [],
  ...over,
});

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

const sequences = [
  sequence("a", {
    steps: [
      step(1, { status: "sent", sentAt: "2026-11-06T12:00:00.000Z" }),
      step(2, { scheduledAt: "2026-11-12T12:00:00.000Z" }),
    ],
  }),
  sequence("b", {
    steps: [
      step(1, { waitReason: "no_account" }),
      step(2, { scheduledAt: "2026-11-10T12:00:00.000Z" }),
    ],
  }),
  sequence("c", {
    status: "paused",
    steps: [step(1, { scheduledAt: "2026-11-09T12:00:00.000Z" })],
  }),
];

describe("pendingEntries", () => {
  it("lists only pending steps of running sequences, the soonest first and the held ones last", () => {
    expect(pendingEntries(sequences).map((e) => `${e.sequence.id}${e.step.order}`)).toEqual([
      "b2",
      "a2",
      "b1",
    ]);
  });
});

describe("SequenceAgenda", () => {
  it("shows each planned send with its sequence, step and what holds it back", () => {
    act(() =>
      root.render(
        <MemoryRouter>
          <SequenceAgenda sequences={sequences} />
        </MemoryRouter>,
      ),
    );
    const text = container.textContent ?? "";
    expect(text).toContain("Agenda · 3 sends");
    expect(text).toContain("Sequência a");
    expect(text).toContain("Passo 2");
    expect(text).toContain("Connect an account for this channel");
    expect(container.querySelector('a[href="/app/sequencias/b"]')).not.toBeNull();
  });

  it("puts each send in the column of its day and walks the weeks", () => {
    const later = sequence("later", {
      steps: [step(1, { scheduledAt: "2026-11-19T12:00:00.000Z" })],
    });
    act(() =>
      root.render(
        <MemoryRouter>
          <SequenceAgenda sequences={[...sequences, later]} />
        </MemoryRouter>,
      ),
    );
    const day = (key: string) => container.querySelector(`[data-day="${key}"]`);
    expect(day("2026-11-10")?.textContent).toContain("Sequência b");
    expect(day("2026-11-10")?.textContent).toContain("09:00");
    expect(day("2026-11-12")?.textContent).toContain("Sequência a");
    expect(day("2026-11-11")?.className).toContain("agenda-empty");
    expect(day("2026-11-19")).toBeNull();
    const previous = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Previous week"]',
    );
    const next = container.querySelector<HTMLButtonElement>('button[aria-label="Next week"]');
    expect(previous?.disabled).toBe(true);
    act(() => next?.click());
    expect(day("2026-11-19")?.textContent).toContain("Sequência later");
    expect(day("2026-11-10")).toBeNull();
    expect(next?.disabled).toBe(true);
  });

  it("shows nothing when no running sequence has a send to plan", () => {
    act(() =>
      root.render(
        <MemoryRouter>
          <SequenceAgenda sequences={[sequence("x", { steps: [step(1)] })]} />
        </MemoryRouter>,
      ),
    );
    expect(container.textContent).toBe("");
  });
});
