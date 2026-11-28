// @vitest-environment jsdom

import type { Sequence } from "@althius/contracts";
import { DEFAULT_SCHEDULE } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  sequences: {
    list: vi.fn(),
    create: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    end: vi.fn(),
  },
  senderAccounts: {
    list: vi.fn(),
    refresh: vi.fn(),
    disconnect: vi.fn(),
    validateWhatsapp: vi.fn(),
    bridged: vi.fn(),
    matrixStart: vi.fn(),
    matrixWait: vi.fn(),
    matrixSubmit: vi.fn(),
    matrixCancel: vi.fn(),
  },
  accounts: { list: vi.fn() },
  contacts: { list: vi.fn() },
}));
vi.mock("../../lib/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});

import { SequencesPage } from "./sequences-page";

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

const sequence = (id: string, status: Sequence["status"], name: string): Sequence => ({
  id,
  accountId: "acc-1",
  accountName: "Acme Cargas",
  accountDomain: "acme.example",
  schedule: DEFAULT_SCHEDULE,
  name,
  status,
  pauseReason: null,
  endedBy: null,
  approvedAt: null,
  nextStep: null,
  createdByName: null,
  createdAt: "2026-10-31T00:00:00.000Z",
  steps: [],
});

let container: HTMLDivElement;
let root: Root;

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <SequencesPage />
          <Where />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  for (const group of [api.sequences, api.senderAccounts, api.accounts, api.contacts]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  api.accounts.list.mockResolvedValue([
    { id: "acc-1", name: "Acme Cargas", domain: "acme.example" },
  ]);
  api.contacts.list.mockResolvedValue([]);
  api.senderAccounts.list.mockResolvedValue([]);
  api.senderAccounts.refresh.mockResolvedValue([]);
  api.senderAccounts.bridged.mockResolvedValue(["whatsapp", "linkedin"]);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const button = (scope: ParentNode, label: string) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent === label);

describe("SequencesPage", () => {
  it("lists the proposed ones first, then active, paused and ended in table rows", async () => {
    api.sequences.list.mockResolvedValue([
      sequence("a", "ended", "Old one"),
      sequence("b", "active", "Running"),
      sequence("c", "proposed", "Waiting"),
      sequence("d", "paused", "Held"),
    ]);
    await mount();
    const names = [...container.querySelectorAll("tbody tr")].map(
      (row) => row.querySelectorAll("a")[1]?.textContent,
    );
    expect(names).toEqual(["Waiting", "Running", "Held", "Old one"]);
  });

  it("filters sequences by lifecycle division tabs", async () => {
    api.sequences.list.mockResolvedValue([
      sequence("p1", "proposed", "Prop 1"),
      sequence("a1", "active", "Run 1"),
      { ...sequence("c1", "ended", "Done 1"), endedBy: "completed" },
      { ...sequence("e1", "ended", "Stop 1"), endedBy: "manual" },
    ]);
    await mount();
    const tab = (prefix: string) =>
      [...container.querySelectorAll("[aria-pressed]")].find((el) =>
        el.textContent?.startsWith(prefix),
      ) as HTMLElement | undefined;

    const rowsText = () =>
      [...container.querySelectorAll("tbody tr")].map(
        (row) => row.querySelectorAll("a")[1]?.textContent,
      );

    await act(async () => tab("To approve")?.click());
    expect(rowsText()).toEqual(["Prop 1"]);

    await act(async () => tab("In cadence")?.click());
    expect(rowsText()).toEqual(["Run 1"]);

    await act(async () => tab("Completed")?.click());
    expect(rowsText()).toEqual(["Done 1"]);

    await act(async () => tab("Ended")?.click());
    expect(rowsText()).toEqual(["Stop 1"]);
  });

  it("acts on a sequence through the API and reads fresh data back", async () => {
    api.sequences.list.mockResolvedValue([sequence("b", "active", "Running")]);
    api.sequences.pause.mockResolvedValue(sequence("b", "paused", "Running"));
    await mount();
    const pause = [...container.querySelectorAll("button")].find((b) => b.textContent === "Pause");
    await act(async () => pause?.click());
    expect(api.sequences.pause).toHaveBeenCalledWith({ id: "b" });
    expect(api.sequences.list.mock.calls.length).toBeGreaterThan(1);
  });

  it("shows the person's sender accounts with Connect available for bridged channels", async () => {
    api.sequences.list.mockResolvedValue([]);
    api.senderAccounts.list.mockResolvedValue([
      { channel: "email", status: "connected", connectedAt: "2026-11-01T00:00:00.000Z" },
    ]);
    await mount();
    expect(container.textContent).toContain("Sender accounts");
    expect(container.textContent).toContain("Connected");
    const whatsapp = [...container.querySelectorAll("li")].find((li) =>
      li.textContent?.includes("WhatsApp"),
    );
    const connect = [...(whatsapp?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Connect",
    );
    expect(connect?.disabled).toBe(false);
  });

  it("links each sequence to its own page", async () => {
    api.sequences.list.mockResolvedValue([sequence("b", "active", "Running")]);
    await mount();
    const link = container.querySelector("tbody tr td:nth-child(2) a");
    expect(link?.textContent).toBe("Running");
    expect(link?.getAttribute("href")).toBe("/app/sequencias/b");
  });

  it("shows the company, progress and next step on each row", async () => {
    const step = (order: number, title: string) => ({
      id: `st-${order}`,
      order,
      channel: "email" as const,
      contactId: null,
      delayDays: 0,
      title,
      subject: "Hello",
      body: "Hi",
      status: order === 1 ? ("sent" as const) : ("pending" as const),
      sentAt: order === 1 ? "2026-11-03T12:00:00.000Z" : null,
      scheduledAt: order === 2 ? "2026-11-04T12:00:00.000Z" : null,
      waitReason: null,
      waitDetail: null,
    });
    api.sequences.list.mockResolvedValue([
      {
        ...sequence("b", "active", "Running"),
        ownerName: "Ana Lima",
        createdByName: "Sofia",
        steps: [step(1, "Intro"), step(2, "Nudge")],
        nextStep: { order: 2, dueAt: "2026-11-04T12:00:00.000Z" },
      },
    ]);
    await mount();
    const row = container.querySelector("tbody tr")?.textContent ?? "";
    expect(row).toContain("Acme Cargas");
    expect(row).toContain("Ana Lima");
    expect(row).toContain("Created by Sofia");
    expect(row).toContain("1/2");
    expect(row).toContain("Nudge");
  });

  it("keeps table headers and Clear filters accessible when unchecking Select all in column filter", async () => {
    api.sequences.list.mockResolvedValue([
      { ...sequence("b", "active", "Running"), ownerName: "Ana Lima" },
    ]);
    await mount();
    const filterBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Filter Status"]',
    );
    expect(filterBtn).not.toBeNull();
    await act(async () => filterBtn?.click());
    const selectAll = document.body.querySelector<HTMLElement>('[aria-label="Select all"]');
    expect(selectAll).not.toBeNull();
    await act(async () => selectAll?.click());

    // Header and Clear filters stay visible even with 0 matched rows so the user is never trapped.
    expect(container.querySelector("table thead")).not.toBeNull();
    expect(container.textContent).toContain("No sequences match this filter");
    const clearBtn = button(container, "Clear filters");
    expect(clearBtn).toBeDefined();
    await act(async () => clearBtn?.click());
    expect(container.textContent).toContain("Running");
  });

  it("creates a sequence by hand and opens it", async () => {
    api.sequences.list.mockResolvedValue([]);
    api.sequences.create.mockResolvedValue({ ...sequence("seq-9", "proposed", "Acme outreach") });
    await mount();
    await act(async () => button(container, "New sequence")?.click());
    const typeInto = async (label: string, value: string) => {
      const input = document.body.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `[aria-label="${label}"]`,
      );
      if (!input) throw new Error(`${label} missing`);
      const prototype =
        input instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(prototype.prototype, "value")?.set;
      await act(async () => {
        setter?.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await typeInto("Name", "Acme outreach");
    await typeInto("Title", "Intro");
    await typeInto("Subject", "Hello");
    await typeInto("Message", "Hi there");
    const create = [...document.body.querySelectorAll("button")].find(
      (b) => b.textContent === "Create",
    );
    await act(async () => create?.click());
    expect(api.sequences.create).toHaveBeenCalledWith({
      accountId: "acc-1",
      name: "Acme outreach",
      steps: [{ channel: "email", title: "Intro", subject: "Hello", body: "Hi there" }],
    });
    expect(container.querySelector('[data-testid="where"]')?.textContent).toBe(
      "/app/sequencias/seq-9",
    );
  });

  it("shows the empty state", async () => {
    api.sequences.list.mockResolvedValue([]);
    await mount();
    expect(container.textContent).toContain("No sequences yet");
    const note = [...container.querySelectorAll("p")].find(
      (p) => p.textContent === "No sequences yet",
    );
    expect(note?.classList.contains("font-hand")).toBe(true);
  });
});
