// @vitest-environment jsdom

import type { Sequence } from "@althius/contracts";
import { DEFAULT_SCHEDULE } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  sequences: {
    list: vi.fn(),
    update: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    end: vi.fn(),
    markStepSent: vi.fn(),
    retryStep: vi.fn(),
    answer: vi.fn(),
  },
  senderAccounts: { validateWhatsapp: vi.fn() },
  accounts: { list: vi.fn() },
  contacts: { list: vi.fn() },
}));
vi.mock("../../lib/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));
vi.mock("../../lib/auth", () => ({
  authClient: { useSession: () => ({ data: { user: { name: "Ana Lima" } } }) },
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { SequencePage } from "./sequence-page";

const step = (order: number, overrides: Partial<Sequence["steps"][number]> = {}) => ({
  id: `st-${order}`,
  order,
  channel: "email" as const,
  linkedinKind: "message" as const,
  contactId: "c-1",
  delayDays: order === 1 ? 0 : 3,
  title: order === 1 ? "Intro" : "Nudge",
  subject: order === 1 ? "Hello" : null,
  body: order === 1 ? "Oi {{primeiro_nome}}, vi a {{empresa}}." : "Setor {{conta.segmento}}?",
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
  status: "proposed",
  pauseReason: null,
  endedBy: null,
  approvedAt: null,
  nextStep: null,
  createdByName: "Chief",
  createdAt: "2026-10-31T00:00:00.000Z",
  steps: [step(1), step(2, { channel: "linkedin", subject: null })],
  ...overrides,
});

const account = {
  id: "acc-1",
  name: "Acme Cargas",
  domain: "acme.example",
  segment: "Logística",
};
const marina = {
  id: "c-1",
  accountId: "acc-1",
  accountName: "Acme Cargas",
  name: "Marina Costa",
  role: null,
  email: "marina@acme.example",
};

let container: HTMLDivElement;
let root: Root;

async function mount(id = "seq-1") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <SequencePage sequenceId={id} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  // The sequences come first and the contacts only after them, so wait until the contacts were asked for and answered.
  for (let waited = 0; waited < 3000; waited += 25) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    if (id === "nope" || api.contacts.list.mock.settledResults.length > 0) break;
  }
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  for (const group of [api.sequences, api.accounts, api.contacts]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  api.sequences.list.mockResolvedValue([sequence()]);
  api.accounts.list.mockResolvedValue([account]);
  api.contacts.list.mockResolvedValue([marina]);
  api.sequences.update.mockResolvedValue(sequence());
  api.sequences.approve.mockResolvedValue(sequence({ status: "active" }));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const field = <T extends HTMLElement>(label: string) =>
  container.querySelector<T>(`[aria-label="${label}"]`);
const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === label);
const stepButtons = () => [...container.querySelectorAll("li button")] as HTMLButtonElement[];
const preview = () => container.querySelector('[aria-label="How it arrives"]');

async function type(label: string, value: string) {
  const input = field<HTMLInputElement | HTMLTextAreaElement>(label);
  if (!input) throw new Error(`${label} missing`);
  const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(prototype.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("SequencePage", () => {
  describe("sending a step by hand", () => {
    const running = (status: Sequence["status"] = "active") =>
      sequence({ status, approvedAt: "2026-11-01T00:00:00.000Z" });
    const manual = () =>
      [...container.querySelectorAll("a")].find((a) => a.href.startsWith("mailto:"));

    it("offers the next step of a running sequence, and records it as sent", async () => {
      api.sequences.list.mockResolvedValue([running()]);
      api.sequences.markStepSent.mockResolvedValue(running());
      await mount();
      expect(manual()?.getAttribute("href")).toContain("mailto:marina@acme.example?subject=Hello");
      await act(async () => button("Mark as sent")?.click());
      expect(api.sequences.markStepSent).toHaveBeenCalledWith({ id: "seq-1", stepId: "st-1" });
    });

    it("offers nothing on a step that is not the next one", async () => {
      api.sequences.list.mockResolvedValue([running()]);
      await mount();
      await act(async () => stepButtons()[1]?.click());
      expect(button("Mark as sent")).toBeUndefined();
    });

    it("holds manual sending on a gated step until the tree question is answered", async () => {
      const gated = sequence({
        status: "active",
        approvedAt: "2026-11-01T00:00:00.000Z",
        steps: [
          step(1, {
            channel: "linkedin",
            linkedinKind: "connection",
            status: "sent",
            sentAt: "2026-11-01T00:00:00.000Z",
          }),
          step(2, {
            channel: "linkedin",
            linkedinKind: "message",
            condition: "connection_accepted",
            branch: "yes",
          }),
          step(3, {
            channel: "email",
            subject: "Alt",
            condition: "connection_accepted",
            branch: "no",
          }),
        ],
      });
      api.sequences.list.mockResolvedValue([gated]);
      await mount();
      await act(async () => stepButtons()[1]?.click());
      expect(button("Mark as sent")).toBeUndefined();

      await act(async () => root.unmount());
      root = createRoot(container);
      api.sequences.list.mockResolvedValue([
        { ...gated, outcomes: { connection_accepted: "yes" } },
      ]);
      await mount();
      await act(async () => stepButtons()[1]?.click());
      expect(button("Mark as sent")).toBeDefined();
    });

    it("offers nothing before the sequence is approved, or after it ended", async () => {
      for (const status of ["proposed", "ended"] as const) {
        api.sequences.list.mockResolvedValue([running(status)]);
        await mount();
        expect(button("Mark as sent")).toBeUndefined();
        await act(async () => root.unmount());
        root = createRoot(container);
      }
    });
  });

  it("shows the sequence, its company and how many people and steps it has", async () => {
    await mount();
    const text = container.textContent ?? "";
    expect(field<HTMLInputElement>("Name")?.value).toBe("Acme outreach");
    expect(text).toContain("Proposed");
    expect(text).toContain("1 contact");
    expect(text).toContain("2 steps");
    expect(container.querySelector('a[href="/app/contas/acc-1"]')).not.toBeNull();
    expect(container.querySelector('a[href="/app/sequencias"]')).not.toBeNull();
  });

  it("names the rule that a reply pauses the whole sequence", async () => {
    await mount();
    expect(container.textContent).toContain(
      "Any reply from this account pauses the whole sequence for human review.",
    );
  });

  it("opens on the first step and moves to another from the list", async () => {
    await mount();
    expect(field<HTMLInputElement>("Title")?.value).toBe("Intro");
    await act(async () => stepButtons()[1]?.click());
    expect(field<HTMLInputElement>("Title")?.value).toBe("Nudge");
  });

  it("shows how the step arrives, filled with the contact, the account and the sender", async () => {
    await mount();
    const filled = [...(preview()?.querySelectorAll('mark[data-kind="value"]') ?? [])].map(
      (mark) => mark.textContent,
    );
    expect(filled).toEqual(["Marina", "Acme Cargas"]);
    await act(async () => stepButtons()[1]?.click());
    expect(
      [...(preview()?.querySelectorAll('mark[data-kind="value"]') ?? [])].map((m) => m.textContent),
    ).toEqual(["Logística"]);
  });

  it("marks a variable the data cannot fill", async () => {
    api.accounts.list.mockResolvedValue([{ ...account, segment: null }]);
    await mount();
    await act(async () => stepButtons()[1]?.click());
    expect(
      [...(preview()?.querySelectorAll('mark[data-kind="missing"]') ?? [])].map(
        (m) => m.textContent,
      ),
    ).toEqual(["{{conta.segmento}}"]);
  });

  it("adds a step, which is blank and selected, and cannot be saved until it is written", async () => {
    await mount();
    await act(async () => button("Add step")?.click());
    expect(stepButtons()).toHaveLength(3);
    expect(field<HTMLInputElement>("Title")?.value).toBe("");
    expect(button("Save")?.hasAttribute("disabled")).toBe(true);
    await type("Title", "Last try");
    await type("Subject", "One more");
    await type("Message", "Still interested?");
    expect(button("Save")?.hasAttribute("disabled")).toBe(false);
  });

  it("saves every step at once and reads the sequence again", async () => {
    await mount();
    await type("Title", "Warm intro");
    await act(async () => button("Save")?.click());
    expect(api.sequences.update).toHaveBeenCalledTimes(1);
    const sent = api.sequences.update.mock.calls[0]?.[0] as {
      id: string;
      steps: { title: string; channel: string; contactId?: string }[];
    };
    expect(sent.id).toBe("seq-1");
    expect(sent.steps.map((item) => item.title)).toEqual(["Warm intro", "Nudge"]);
    expect(sent.steps.map((item) => item.channel)).toEqual(["email", "linkedin"]);
    expect(sent.steps[0]?.contactId).toBe("c-1");
    expect(api.sequences.list.mock.calls.length).toBeGreaterThan(1);
  });

  it("renames the sequence and saves it with its steps", async () => {
    await mount();
    await type("Name", "Acme warm outreach");
    await act(async () => button("Save")?.click());
    const sent = api.sequences.update.mock.calls[0]?.[0] as { name: string; steps: unknown[] };
    expect(sent.name).toBe("Acme warm outreach");
    expect(sent.steps).toHaveLength(2);
  });

  it("drops the changes on Discard", async () => {
    await mount();
    expect(button("Discard")).toBeUndefined();
    await type("Title", "Warm intro");
    expect(stepButtons()[0]?.textContent).toContain("Warm intro");
    await act(async () => button("Discard")?.click());
    expect(field<HTMLInputElement>("Title")?.value).toBe("Intro");
    expect(button("Discard")).toBeUndefined();
    expect(button("Save")?.hasAttribute("disabled")).toBe(true);
  });

  it("moves a step down and deletes it from the editor, the selection following", async () => {
    await mount();
    await act(async () => field<HTMLButtonElement>("Move down")?.click());
    expect(stepButtons().map((item) => item.textContent)).toEqual([
      expect.stringContaining("Nudge"),
      expect.stringContaining("Intro"),
    ]);
    expect(field<HTMLInputElement>("Title")?.value).toBe("Intro");
    await act(async () => field<HTMLButtonElement>("Delete step")?.click());
    expect(stepButtons()).toHaveLength(1);
    expect(field<HTMLButtonElement>("Delete step")?.disabled).toBe(true);
  });

  it("keeps a decision off while there are changes that were not saved", async () => {
    await mount();
    expect(button("Approve")?.hasAttribute("disabled")).toBe(false);
    await type("Title", "Warm intro");
    expect(button("Approve")?.hasAttribute("disabled")).toBe(true);
    await act(async () => button("Save")?.click());
    expect(button("Approve")?.hasAttribute("disabled")).toBe(false);
  });

  it("approves from the page", async () => {
    await mount();
    await act(async () => button("Approve")?.click());
    expect(api.sequences.approve).toHaveBeenCalledWith({ id: "seq-1" });
  });

  it("says it failed and reads the sequence again, which may have been decided meanwhile", async () => {
    api.sequences.update.mockRejectedValue(new Error("not proposed"));
    await mount();
    await type("Title", "Warm intro");
    api.sequences.list.mockResolvedValue([
      sequence({ status: "active", approvedAt: "2026-11-02T00:00:00.000Z" }),
    ]);
    await act(async () => button("Save")?.click());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(container.textContent).toContain("Couldn't do it. Try again.");
    expect(container.textContent).toContain("Active");
    expect(button("Save")).toBeUndefined();
    expect(field("Title")).toBeNull();
    expect(field("Message")).toBeNull();
  });

  it("changes the schedule of a sequence that is already running, without touching its steps", async () => {
    api.sequences.list.mockResolvedValue([
      sequence({ status: "active", approvedAt: "2026-11-02T00:00:00.000Z" }),
    ]);
    await mount();
    const toggle = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Schedule"),
    );
    await act(async () => toggle?.click());
    await type("Daily limit", "8");
    const saveSchedule = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Save schedule",
    );
    await act(async () => saveSchedule?.click());
    expect(api.sequences.update).toHaveBeenCalledTimes(1);
    expect(api.sequences.update).toHaveBeenCalledWith({
      id: "seq-1",
      schedule: { ...DEFAULT_SCHEDULE, dailyLimit: 8 },
    });
  });

  it("is read-only once active until Edit steps is clicked, and still shows how it arrives", async () => {
    api.sequences.list.mockResolvedValue([
      sequence({ status: "active", approvedAt: "2026-11-02T00:00:00.000Z" }),
    ]);
    await mount();
    expect(button("Save")).toBeUndefined();
    expect(button("Add step")).toBeUndefined();
    expect(field("Title")).toBeNull();
    expect(field("Message")).toBeNull();
    expect(button("Pause")).toBeDefined();
    expect(button("Edit steps")).toBeDefined();
    expect(preview()?.textContent).toContain("Oi Marina");

    // Clicking Edit steps enters edit mode for pending steps
    await act(async () => button("Edit steps")?.click());
    expect(button("Save")).toBeDefined();
    expect(field("Title")).not.toBeNull();
  });

  it("says the sequence was not found", async () => {
    await mount("nope");
    expect(container.textContent).toContain("Sequence not found");
    expect(container.querySelector('a[href="/app/sequencias"]')).not.toBeNull();
  });

  it("shows a retry action on blocked steps of an active sequence and calls retryStep", async () => {
    api.sequences.list.mockResolvedValue([
      sequence({
        status: "active",
        approvedAt: "2026-11-02T00:00:00.000Z",
        steps: [step(1, { waitReason: "send_failed", waitDetail: "bridge_error" })],
      }),
    ]);
    api.sequences.retryStep.mockResolvedValue(
      sequence({ status: "active", approvedAt: "2026-11-02T00:00:00.000Z" }),
    );
    await mount();
    expect(container.textContent).toContain("Sending failed (bridge_error)");
    await act(async () => button("Retry")?.click());
    expect(api.sequences.retryStep).toHaveBeenCalledWith({ id: "seq-1", stepId: "st-1" });
  });
});
