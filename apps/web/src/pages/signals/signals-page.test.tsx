// @vitest-environment jsdom

import { SIGNAL_TYPES, signalTypesByNiche } from "@althius/core/signal-catalog";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  bots: { list: vi.fn() },
  routines: { listForMentions: vi.fn(), create: vi.fn(), update: vi.fn() },
  accounts: { list: vi.fn() },
  sequences: { list: vi.fn() },
  signalConnectors: { get: vi.fn(), save: vi.fn(), remove: vi.fn() },
  signalProbes: { setup: vi.fn(), approve: vi.fn(), reject: vi.fn(), disconnect: vi.fn() },
  senderAccounts: {
    matrixStart: vi.fn(),
    matrixSubmit: vi.fn(),
    matrixWait: vi.fn(),
    matrixCancel: vi.fn(),
  },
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
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { SignalsPage } from "./signals-page";

const routine = (id: string, name: string, active = true) => ({
  id,
  botId: "b-1",
  name,
  prompt: "p",
  crons: ["0 9 * * 1-5"],
  timezone: "America/Sao_Paulo",
  active,
  notify: true,
  webhookEnabled: false,
  githubEnabled: false,
  messageProvider: null,
  modelProvider: null,
  modelId: null,
  thinkingLevel: null,
  watch: null,
  watchState: null,
  lastRunAt: null,
  nextRunAt: "2026-11-02T12:00:00.000Z",
  createdAt: "",
});

const account = (id: string, name: string, firedAt: string | null, hotSignals = 0) => ({
  id,
  spaceId: "s",
  name,
  domain: `${id}.example`,
  segment: null,
  fit: null,
  stage: "discovery",
  hotSignals,
  lastSignal: firedAt ? { phrase: `Opened a role at ${name}`, firedAt, source: null } : null,
  lastContactAt: null,
  contactCount: 0,
  committee: [],
  createdByBotId: null,
  createdByUserId: null,
  archivedAt: null,
  createdAt: "",
  updatedAt: "",
});

let container: HTMLDivElement;
let root: Root;

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <SignalsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  for (const group of [
    api.bots,
    api.routines,
    api.accounts,
    api.sequences,
    api.signalConnectors,
    api.signalProbes,
  ]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  api.bots.list.mockResolvedValue([{ id: "b-1", name: "Chief" }]);
  api.routines.listForMentions.mockResolvedValue([
    {
      botId: "b-1",
      routines: [routine("r-1", "Signal · Vagas no Indeed"), routine("r-2", "Daily news", true)],
    },
  ]);
  api.routines.create.mockResolvedValue(routine("r-3", "x"));
  api.routines.update.mockResolvedValue(routine("r-1", "x"));
  api.accounts.list.mockResolvedValue([]);
  api.sequences.list.mockResolvedValue([]);
  api.signalConnectors.get.mockResolvedValue({
    apify: false,
    whatsappProbe: false,
    canManage: true,
  });
  api.signalConnectors.save.mockResolvedValue({ ok: true });
  api.signalProbes.setup.mockResolvedValue(probeSetup());
  api.signalProbes.approve.mockResolvedValue({ ok: true });
});

const probe = {
  id: "p-1",
  accountId: "a-1",
  accountName: "Acme",
  toPhone: "5511999990000",
  message: "Oi, vocês atendem em Campinas?",
  status: "proposed" as const,
  createdAt: "",
  sentAt: null,
  firstReplyAt: null,
  score: null,
  summary: null,
};

function probeSetup(overrides: Record<string, unknown> = {}) {
  return {
    bridged: true,
    connectedAt: null,
    usedThisMonth: 2,
    monthlyLimit: 10,
    creditsPerTest: 5,
    probes: [],
    ...overrides,
  };
}

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const button = (scope: ParentNode, label: string) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent === label);
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
const overview = () =>
  Object.fromEntries(
    [...container.querySelectorAll("#my-signals dl > div")].map((tile) => [
      tile.querySelector("dt")?.textContent,
      tile.querySelector("dd")?.textContent,
    ]),
  );

/** A side card of a shelf moves to the centre on its first click and opens on the next. */
async function open(card: Element | null) {
  const target = card?.querySelector("button");
  if (!target) throw new Error("card missing");
  for (let tries = 0; tries < 3 && !dialog(); tries++) {
    await act(async () => target.click());
  }
}

describe("SignalsPage", () => {
  it("writes the note by hand when no signal is monitored yet", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    const note = [...container.querySelectorAll("p")].find(
      (p) => p.textContent === "No signals monitored yet",
    );
    expect(note?.classList.contains("font-hand")).toBe(true);
  });

  it("lists my signals and leaves out routines that are not signal monitors", async () => {
    await mount();
    const mine = container.querySelector("#my-signals")?.textContent ?? "";
    expect(mine).toContain("Vagas no Indeed");
    expect(mine).not.toContain("Daily news");
  });

  it("pauses a monitor", async () => {
    await mount();
    await act(async () => button(container.querySelector("#my-signals")!, "Pause")?.click());
    expect(api.routines.update).toHaveBeenCalledWith({ routineId: "r-1", active: false });
  });

  it("counts the active signals, the hot accounts and the running sequences", async () => {
    api.accounts.list.mockResolvedValue([
      account("a", "Acme", "2026-10-30T00:00:00.000Z", 2),
      account("b", "Beta", null, 0),
      account("c", "Cargo", "2026-10-20T00:00:00.000Z", 1),
    ]);
    api.sequences.list.mockResolvedValue([{ id: "s1" }, { id: "s2" }]);
    await mount();
    expect(overview()).toEqual({
      "Active signals": "1",
      "Hot accounts": "2",
      Sequences: "2",
    });
    expect(api.sequences.list).toHaveBeenCalledWith({ status: "active" }, expect.anything());
  });

  it("shows the companies a signal detected last, newest first", async () => {
    api.accounts.list.mockResolvedValue([
      account("a", "Acme", "2026-10-20T00:00:00.000Z"),
      account("b", "Beta", "2026-10-30T00:00:00.000Z"),
      account("c", "Cargo", null),
    ]);
    await mount();
    const list = container.querySelector('ul[aria-label="Latest companies detected"]');
    const names = [...(list?.querySelectorAll("li") ?? [])].map((li) => li.textContent ?? "");
    expect(names).toHaveLength(2);
    expect(names[0]).toContain("Beta");
    expect(names[0]).toContain("Opened a role at Beta");
    expect(names[1]).toContain("Acme");
  });

  it("says nothing was detected yet instead of an empty list", async () => {
    await mount();
    expect(container.querySelector('ul[aria-label="Latest companies detected"]')).toBeNull();
    expect(container.textContent).toContain("No company detected yet");
  });

  it("features a signal of the week from the catalog and opens it", async () => {
    await mount();
    const hero = container.querySelector('section[aria-label^="Signal of the week:"]');
    const name = hero?.querySelector("h2")?.textContent;
    expect(SIGNAL_TYPES.some((type) => type.name === name)).toBe(true);
    await act(async () => button(hero!, "See the signal")?.click());
    expect(dialog()?.textContent).toContain(name);
  });

  it("monitors a catalog signal on a schedule, with the bot's own tools", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    await open(container.querySelector('article[aria-label="Vagas no Indeed"]'));
    const opened = dialog();
    if (!opened) throw new Error("dialog missing");
    await act(async () => button(opened, "Monitor")?.click());
    expect(api.routines.create).toHaveBeenCalledTimes(1);
    const sent = api.routines.create.mock.calls[0]?.[0] as {
      botId: string;
      name: string;
      crons: string[];
      active: boolean;
      prompt: string;
    };
    expect(sent).toMatchObject({
      botId: "b-1",
      name: "Signal · Vagas no Indeed",
      crons: ["0 9 * * 1-5"],
      active: true,
    });
    expect(sent.prompt).toContain("signal_add");
  });

  it("does not offer to monitor a signal that is already monitored", async () => {
    await mount();
    await open(container.querySelector('article[aria-label="Vagas no Indeed"]'));
    const opened = dialog();
    expect(opened?.textContent).toContain("Monitoring");
    expect(button(opened!, "Monitor")).toBeUndefined();
  });

  it("ranks the signals with active monitors on their own shelf", async () => {
    await mount();
    const shelf = container.querySelector("#shelf-most-active");
    expect(shelf?.querySelector('article[aria-label="Vagas no Indeed"]')).not.toBeNull();
  });

  it("leaves that shelf out while no monitor is active", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    expect(container.querySelector("#shelf-most-active")).toBeNull();
  });

  it("narrows the shelves by niche", async () => {
    await mount();
    const inFamilies = () =>
      container.querySelectorAll('section[id^="shelf-family-"] article').length;
    expect(inFamilies()).toBe(SIGNAL_TYPES.length);
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="Niche"]');
    if (!select) throw new Error("niche select missing");
    await act(async () => {
      select.value = "logistica-e-transporte";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(inFamilies()).toBe(signalTypesByNiche("logistica-e-transporte").length);
    expect(inFamilies()).toBeLessThan(SIGNAL_TYPES.length);
  });

  it("points to the bot's chat for a signal the catalog lacks", async () => {
    await mount();
    expect(container.querySelector('a[href="/app/b-1"]')).not.toBeNull();
  });

  it("shows what a signal uses on its card", async () => {
    await mount();
    const card = container.querySelector('article[aria-label="Vagas no Indeed"]');
    expect(card?.querySelector('[data-testid="collector-badges"]')?.textContent).toContain(
      "Althius intelligence",
    );
  });

  it("asks for an Apify key before a signal that needs it can be monitored", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    await open(
      container.querySelector('article[aria-label="Avaliações no G2 e outras plataformas"]'),
    );
    const opened = dialog();
    if (!opened) throw new Error("dialog missing");
    expect(opened.textContent).toContain("Apify");
    expect(button(opened, "Monitor")).toBeUndefined();
    await act(async () => button(opened, "Connect Apify")?.click());
    const keyDialog = [...document.body.querySelectorAll('[role="dialog"]')].at(-1);
    const input = keyDialog?.querySelector<HTMLInputElement>('input[type="password"]');
    if (!input) throw new Error("key input missing");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "apify_api_secret");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button(keyDialog!, "Save")?.click());
    expect(api.signalConnectors.save).toHaveBeenCalledWith({
      connectorId: "apify",
      token: "apify_api_secret",
    });
  });

  it("keeps a signal with no source yet off", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    await open(container.querySelector('article[aria-label="Visitas ao site"]'));
    const opened = dialog();
    expect(opened?.textContent).toContain("Coming soon");
    expect(button(opened!, "Monitor")).toBeUndefined();
  });

  it("warns about the test WhatsApp and asks to connect it for the hidden customer", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    await open(container.querySelector('article[aria-label="Teste de atendimento (lead oculto)"]'));
    await settle();
    const opened = dialog();
    expect(opened?.querySelector('[data-testid="probe-notice"]')?.textContent).toContain(
      "personal WhatsApp number",
    );
    expect(button(opened!, "Connect WhatsApp")).toBeDefined();
    expect(button(opened!, "Monitor")).toBeUndefined();
    expect(opened?.textContent).toContain("2 of 10 tests this month");
  });

  it("sends a hidden-customer test only once a person approves it", async () => {
    api.signalConnectors.get.mockResolvedValue({
      apify: false,
      whatsappProbe: true,
      canManage: true,
    });
    api.signalProbes.setup.mockResolvedValue(
      probeSetup({ connectedAt: "2026-11-01T12:00:00.000Z", probes: [probe] }),
    );
    await mount();
    await open(container.querySelector('article[aria-label="Teste de atendimento (lead oculto)"]'));
    await settle();
    const opened = dialog();
    if (!opened) throw new Error("dialog missing");
    expect(api.signalProbes.approve).not.toHaveBeenCalled();
    expect(button(opened, "Monitor")).toBeDefined();
    await act(async () => button(opened, "Approve and send")?.click());
    expect(api.signalProbes.approve).toHaveBeenCalledWith({
      id: "p-1",
      message: "Oi, vocês atendem em Campinas?",
    });
  });
});
