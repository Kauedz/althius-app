// @vitest-environment jsdom

import { LinkFaviconsContext } from "@althius/chat-ui/web";
import type { Contact, Sequence } from "@althius/contracts";
import { DEFAULT_SCHEDULE } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
    "message" in parts
      ? parts.message
      : parts.reduce(
          (text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`,
          "",
        );
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { SequenceTimeline } from "./sequence-timeline";

const step = (order: number, overrides: Partial<Sequence["steps"][number]> = {}) => ({
  id: `st-${order}`,
  order,
  channel: "email" as const,
  linkedinKind: "message" as const,
  contactId: null,
  delayDays: 0,
  title: `Step ${order}`,
  subject: null,
  body: `Body ${order}`,
  status: "pending" as const,
  sentAt: null,
  ...overrides,
});

const sequence = (overrides: Partial<Sequence> = {}): Sequence => ({
  id: "seq-1",
  accountId: "acc-1",
  accountName: "Acme Cargas",
  accountDomain: "acme.example",
  schedule: DEFAULT_SCHEDULE,
  name: "Acme outreach",
  status: "active",
  pauseReason: null,
  endedBy: null,
  approvedAt: "2026-11-01T00:00:00.000Z",
  nextStep: { order: 2, dueAt: "2026-11-12T00:00:00.000Z" },
  createdByName: "Chief",
  createdAt: "2026-10-31T00:00:00.000Z",
  steps: [
    step(1, { status: "sent", sentAt: "2026-11-02T12:00:00.000Z", subject: "Hello" }),
    step(2, { channel: "whatsapp", delayDays: 2, body: "Oi, tudo bem?" }),
    step(3, { channel: "linkedin", delayDays: 3 }),
  ],
  ...overrides,
});

const rita = {
  id: "c-1",
  accountId: "acc-1",
  accountName: "Acme Cargas",
  name: "Rita Souza",
} as Contact;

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

const show = (value: Sequence, contacts: Contact[] = [rita]) =>
  act(async () =>
    root.render(
      <MemoryRouter>
        <LinkFaviconsContext.Provider value={false}>
          <SequenceTimeline
            sequence={value}
            contacts={contacts}
            senderName="Kauê"
            onAction={vi.fn(async () => {})}
          />
        </LinkFaviconsContext.Provider>
      </MemoryRouter>,
    ),
  );

const steps = () => [...container.querySelectorAll<HTMLElement>('[data-testid="sequence-step"]')];

describe("SequenceTimeline", () => {
  it("lays the steps on a line, each by its channel, and says which went out and which is next", async () => {
    await show(sequence());
    expect(steps().map((item) => item.dataset.state)).toEqual(["sent", "next", "waiting"]);
    expect(
      steps().map((item) => item.querySelector("svg[data-channel]")?.getAttribute("data-channel")),
    ).toEqual(["email", "whatsapp", "linkedin"]);
    expect(container.textContent).toContain("1 of 3 sent");
    expect(container.textContent).toContain("Next: Step 2");
  });

  it("opens the next step to its message and folds the others until asked", async () => {
    await show(sequence());
    const messages = () => container.querySelectorAll('[data-testid="sequence-step-message"]');
    expect(messages()).toHaveLength(1);
    expect(steps()[1]?.querySelector('[data-testid="sequence-step-message"]')).not.toBeNull();
    const toggle = [...(steps()[0]?.querySelectorAll("button") ?? [])].find(
      (button) => button.textContent === "Show message",
    );
    await act(async () => toggle?.click());
    expect(messages()).toHaveLength(2);
    expect(steps()[0]?.textContent).toContain("Hide message");
  });

  it("draws the message as the channel shows it, with the contact's name filled in", async () => {
    await show(
      sequence({
        steps: [step(1, { channel: "whatsapp", contactId: "c-1", body: "Oi {{primeiro_nome}}" })],
        nextStep: { order: 1, dueAt: "2026-11-12T00:00:00.000Z" },
      }),
    );
    const message = container.querySelector('[data-testid="sequence-step-message"]');
    expect(message?.textContent).toContain("Rita");
  });

  it("offers what the status allows, and names the sequence as a link to its page", async () => {
    await show(sequence());
    const link = container.querySelector<HTMLAnchorElement>("h4 a");
    expect(link?.getAttribute("href")).toBe("/app/sequencias/seq-1");
    const buttons = [...container.querySelectorAll("button")].map((button) => button.textContent);
    expect(buttons).toContain("Pause");
    expect(buttons).toContain("End");
  });

  it("shows when nothing is next, as for a sequence that ended", async () => {
    await show(
      sequence({
        status: "ended",
        nextStep: null,
        steps: [step(1, { status: "sent", sentAt: "2026-11-02T12:00:00.000Z" })],
      }),
    );
    expect(steps().map((item) => item.dataset.state)).toEqual(["sent"]);
    expect(container.textContent).not.toContain("Next:");
  });
});
