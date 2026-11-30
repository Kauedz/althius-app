// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const translate = (parts: unknown, ...values: unknown[]) => {
    if (typeof parts === "string") return parts;
    if (parts && typeof parts === "object" && !Array.isArray(parts)) {
      const descriptor = parts as {
        id?: string;
        message?: string;
        values?: Record<string, unknown>;
      };
      const vals = (values[0] as Record<string, unknown> | undefined) ?? descriptor.values ?? {};
      return String(descriptor.message ?? descriptor.id ?? "").replace(
        /\{(\w+)\}/g,
        (_, key: string) => String(vals[key] ?? `{${key}}`),
      );
    }
    const strings = parts as TemplateStringsArray;
    return strings.reduce(
      (text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`,
      "",
    );
  };
  return {
    useLingui: () => ({ t: translate, _: translate, i18n: { _: translate, t: translate } }),
    Plural: (props: { value: number; one: string; other: string }) =>
      (props.value === 1 ? props.one : props.other).replace("#", String(props.value)),
    Trans: (props: {
      children?: ReactNode;
      message?: string;
      id?: string;
      values?: Record<string, unknown>;
    }) => {
      if (props.children != null) return props.children;
      const template = props.message ?? props.id ?? "";
      const values = props.values ?? {};
      return String(template).replace(/\{(\w+)\}/g, (_, key: string) =>
        String(values[key] ?? `{${key}}`),
      );
    },
  };
});
vi.mock("@lingui/react", () => {
  const translate = (parts: unknown, ...values: unknown[]) => {
    if (typeof parts === "string") return parts;
    if (parts && typeof parts === "object" && !Array.isArray(parts)) {
      const descriptor = parts as {
        id?: string;
        message?: string;
        values?: Record<string, unknown>;
      };
      const vals = (values[0] as Record<string, unknown> | undefined) ?? descriptor.values ?? {};
      return String(descriptor.message ?? descriptor.id ?? "").replace(
        /\{(\w+)\}/g,
        (_, key: string) => String(vals[key] ?? `{${key}}`),
      );
    }
    const strings = parts as TemplateStringsArray;
    return strings.reduce(
      (text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`,
      "",
    );
  };
  return {
    useLingui: () => ({ t: translate, _: translate, i18n: { _: translate, t: translate } }),
    Trans: (props: {
      children?: ReactNode;
      message?: string;
      id?: string;
      values?: Record<string, unknown>;
    }) => {
      if (props.children != null) return props.children;
      const template = props.message ?? props.id ?? "";
      const values = props.values ?? {};
      return String(template).replace(/\{(\w+)\}/g, (_, key: string) =>
        String(values[key] ?? `{${key}}`),
      );
    },
  };
});

const api = vi.hoisted(() => ({
  bots: { list: vi.fn() },
  routines: { listForMentions: vi.fn(), create: vi.fn(), update: vi.fn() },
  accounts: { list: vi.fn() },
  sequences: { list: vi.fn() },
  signalConnectors: { get: vi.fn() },
  connections: { begin: vi.fn(), complete: vi.fn(), list: vi.fn() },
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

// The hidden-customer test is hidden on the screens for now; these tests still cover its panel.
vi.mock("../../lib/signals/visible-signals", async () => {
  const { signalTypesToFollow } = await import("@althius/core/signal-catalog");
  return {
    isHiddenSignal: () => false,
    visibleSignalTypes: () => signalTypesToFollow(),
    hiddenSignalTypes: () => [],
  };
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
    api.connections,
    api.signalProbes,
  ]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  api.bots.list.mockResolvedValue([{ id: "b-1", name: "Chief" }]);
  api.routines.listForMentions.mockResolvedValue([
    {
      botId: "b-1",
      routines: [routine("r-1", "Signal · Vagas"), routine("r-2", "Daily news", true)],
    },
  ]);
  api.routines.create.mockResolvedValue(routine("r-3", "x"));
  api.routines.update.mockResolvedValue(routine("r-1", "x"));
  api.accounts.list.mockResolvedValue([]);
  api.sequences.list.mockResolvedValue([]);
  api.signalConnectors.get.mockResolvedValue({
    apify: false,
    apifyAvailable: true,
    whatsappProbe: false,
    canManage: true,
  });
  api.signalProbes.setup.mockResolvedValue(probeSetup());
  api.signalProbes.approve.mockResolvedValue({ ok: true });
});

const probe = {
  id: "p-1",
  replies: [],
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
    creditsPerTest: 3,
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
    expect(mine).toContain("Vagas");
    expect(mine).not.toContain("Daily news");
  });

  it("lists the catalog by family, with no coming-soon banner or row", async () => {
    await mount();
    expect(container.querySelector('[data-testid="signals-hero"]')).toBeNull();
    expect(container.querySelector('[data-testid="upcoming-signals"]')).toBeNull();
    const sections = container.querySelectorAll('section[id^="family-"]');
    expect(sections.length).toBeGreaterThan(0);
    for (const section of sections) {
      expect(section.querySelector("h2")?.textContent).toBeTruthy();
      expect(section.querySelectorAll("article").length).toBeGreaterThan(0);
    }
  });

  it("pauses a monitor", async () => {
    await mount();
    const pause = container
      .querySelector("#my-signals")
      ?.querySelector<HTMLButtonElement>('button[aria-label^="Pause"]');
    await act(async () => pause?.click());
    expect(api.routines.update).toHaveBeenCalledWith({ routineId: "r-1", active: false });
  });

  it("counts the active signals, the hot accounts and the running sequences", async () => {
    api.accounts.list.mockResolvedValue([
      account("a", "Acme", "2026-10-30T00:00:00.000Z", 2),
      account("b", "Beta", null, 0),
      account("c", "Cargo", "2026-10-20T00:00:00.000Z", 1),
    ]);
    api.sequences.list.mockResolvedValue([{ id: "s1" }, { id: "s2" }]);
    // The tiles count up; reduced motion lands them on their exact values at once.
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes("reduce"),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    await mount();
    window.matchMedia = matchMedia;
    expect(overview()).toEqual({
      "Active signals": "1",
      "Hot accounts": "2",
      Sequences: "2",
    });
    expect(api.sequences.list).toHaveBeenCalledWith({ status: "active" }, expect.anything());
  });

  it("has one catalog for watching and for prospecting: no tabs and no way into Descoberta", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    expect(container.querySelector('[role="tab"]')).toBeNull();
    expect(container.querySelector('article[aria-label="Job openings"]')).not.toBeNull();
    await open(container.querySelector('article[aria-label="Job openings"]'));
    expect(dialog()?.querySelector('a[href*="tab=discovery"]')).toBeNull();
  });

  it("runs a signal on the day and time the person picks, with no cron to write", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    await open(container.querySelector('article[aria-label="Job openings"]'));
    const opened = dialog();
    if (!opened) throw new Error("dialog missing");
    const trigger = opened.querySelector<HTMLElement>('[aria-label="Frequency"]');
    await act(async () => trigger?.click());
    const weekly = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (el) => el.textContent?.trim() === "Every week",
    );
    await act(async () => weekly?.click());
    const days = opened.querySelector('[aria-label="Days of the week"]');
    // The week reads Monday first: the fifth button is Friday.
    const day = (index: number) => days?.querySelectorAll("button")[index];
    await act(async () => day(4)?.click());
    await act(async () => day(0)?.click());
    const time = opened.querySelector<HTMLInputElement>('input[type="time"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(time, "17:30");
      time?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button(opened, "Monitor")?.click());
    const sent = api.routines.create.mock.calls[0]?.[0] as { crons: string[] };
    expect(sent.crons).toEqual(["30 17 * * 5"]);
  });

  it("monitors a catalog signal on a schedule, with the bot's own tools", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    await open(container.querySelector('article[aria-label="Job openings"]'));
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
      agentContext?: string;
    };
    expect(sent).toMatchObject({
      botId: "b-1",
      name: "Signal · Vagas",
      crons: ["0 9 * * 1-5"],
      active: true,
    });
    expect(sent.prompt).toContain("Job openings");
    expect(sent.prompt).not.toContain("signal_add");
    expect(sent.prompt).not.toContain("account_list");
    expect(sent.prompt).not.toContain("signal_collect");
    expect(sent.agentContext).toContain("signal_add");
    expect(sent.agentContext).toContain('"vagas"');
  });

  it("looks only at recent postings of one job when asked", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    await open(container.querySelector('article[aria-label="Job openings"]'));
    const opened = dialog();
    if (!opened) throw new Error("dialog missing");
    const posted = opened.querySelector<HTMLElement>('[aria-label="Posted"]');
    await act(async () => posted?.click());
    const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (el) => el.textContent?.trim() === "Last 48 hours",
    );
    await act(async () => option?.click());
    const role = opened.querySelector<HTMLInputElement>('input[aria-label="Job title"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(role, "SDR");
      role?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button(opened, "Monitor")?.click());
    const sent = api.routines.create.mock.calls[0]?.[0] as { prompt: string; agentContext: string };
    expect(sent.prompt).toContain("published in the last 48 hours");
    expect(sent.prompt).toContain("Only for this job: SDR.");
    expect(sent.agentContext).toContain('topic "SDR"');
    expect(sent.agentContext).toContain("within the last 48 hours");
  });

  it("watches only the kinds that stay ticked", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    await open(container.querySelector('article[aria-label="News"]'));
    const opened = dialog();
    if (!opened) throw new Error("dialog missing");
    const boxes = [...opened.querySelectorAll<HTMLElement>('[role="checkbox"]')];
    expect(boxes.length).toBeGreaterThan(5);
    await act(async () => boxes[0]?.click());
    await act(async () => button(opened, "Monitor")?.click());
    const sent = api.routines.create.mock.calls[0]?.[0] as {
      prompt: string;
      agentContext?: string;
    };
    expect(sent.prompt).not.toContain('"noticias"');
    expect(sent.agentContext ?? "").not.toContain('"noticias"');
    expect(sent.agentContext?.match(/"[a-z-]+"/g)?.length).toBeGreaterThan(3);
  });

  it("does not let every kind be unticked into a monitor with nothing to watch", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    await open(container.querySelector('article[aria-label="Advertisements"]'));
    const opened = dialog();
    if (!opened) throw new Error("dialog missing");
    for (const box of opened.querySelectorAll<HTMLElement>('[role="checkbox"]')) {
      await act(async () => box.click());
    }
    expect(button(opened, "Monitor")?.disabled).toBe(true);
  });

  it("does not offer to monitor a signal that is already monitored", async () => {
    await mount();
    await open(container.querySelector('article[aria-label="Job openings"]'));
    const opened = dialog();
    expect(opened?.textContent).toContain("Monitoring");
    expect(button(opened!, "Monitor")).toBeUndefined();
  });

  it("offers no way to describe a signal: the signals are the catalog's", async () => {
    await mount();
    expect(container.querySelector('a[href="/app/b-1"]')).toBeNull();
    expect(container.textContent).not.toContain("Describe a signal");
  });

  it("shows what a signal uses on its card", async () => {
    await mount();
    const card = container.querySelector('article[aria-label="Job openings"]');
    expect(card?.querySelector('[data-testid="collector-badges"]')?.textContent).toContain(
      "Althius intelligence",
    );
  });

  it("connects Apify through Composio for a signal that reads more with it", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    api.connections.begin.mockResolvedValue({
      connectionId: "c-1",
      authorizationUrl: "https://connect.composio.dev/apify",
    });
    api.connections.complete.mockResolvedValue({ status: "connected" });
    const popup = vi.spyOn(window, "open").mockReturnValue(null);
    await mount();
    await open(container.querySelector('article[aria-label="Reputation"]'));
    const opened = dialog();
    if (!opened) throw new Error("dialog missing");
    expect(opened.querySelector("input[type=password]")).toBeNull();
    api.signalConnectors.get.mockResolvedValue({
      apify: true,
      apifyAvailable: true,
      whatsappProbe: false,
      canManage: true,
    });
    await act(async () => button(opened, "Connect data source")?.click());
    await settle();
    expect(api.connections.begin).toHaveBeenCalledWith({
      connectorId: "composio",
      provider: "apify",
      displayName: "Data source",
    });
    expect(popup).toHaveBeenCalledWith(
      "https://connect.composio.dev/apify",
      "althius-apify-connect",
      expect.any(String),
    );
    expect(dialog()?.querySelector('[data-testid="apify-connection"]')?.textContent).toBe(
      "Data source connected",
    );
    expect(button(dialog()!, "Monitor")).toBeDefined();
    popup.mockRestore();
  });

  it("asks a member to have an owner or admin connect Apify", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    api.signalConnectors.get.mockResolvedValue({
      apify: false,
      apifyAvailable: true,
      whatsappProbe: false,
      canManage: false,
    });
    await mount();
    await open(container.querySelector('article[aria-label="Reputation"]'));
    const opened = dialog();
    expect(button(opened!, "Connect data source")).toBeUndefined();
    expect(opened?.textContent).toContain(
      "Ask a workspace owner or admin to connect the data source.",
    );
  });

  it("warns about the test WhatsApp and asks to connect it for the hidden customer", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    await mount();
    await open(container.querySelector('article[aria-label="Mystery shopper test"]'));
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
      apifyAvailable: true,
      whatsappProbe: true,
      canManage: true,
    });
    api.signalProbes.setup.mockResolvedValue(
      probeSetup({ connectedAt: "2026-11-01T12:00:00.000Z", probes: [probe] }),
    );
    await mount();
    await open(container.querySelector('article[aria-label="Mystery shopper test"]'));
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

  async function openProbe(probes: unknown[]) {
    api.signalConnectors.get.mockResolvedValue({
      apify: false,
      apifyAvailable: true,
      whatsappProbe: true,
      canManage: true,
    });
    api.signalProbes.setup.mockResolvedValue(
      probeSetup({ connectedAt: "2026-11-01T12:00:00.000Z", probes }),
    );
    await mount();
    await open(container.querySelector('article[aria-label="Mystery shopper test"]'));
    await settle();
    const opened = dialog();
    if (!opened) throw new Error("dialog missing");
    return opened;
  }

  async function type(input: HTMLInputElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it("sets aside a number without WhatsApp and sends to the other number given", async () => {
    const opened = await openProbe([{ ...probe, status: "no_whatsapp" }]);
    expect(opened.textContent).toContain("No WhatsApp on this number");
    const send = () => button(opened, "Approve and send");
    expect(send()?.disabled).toBe(true);
    const phone = opened.querySelector<HTMLInputElement>('input[inputmode="tel"]');
    if (!phone) throw new Error("phone input missing");
    await type(phone, "11 91234-5678");
    expect(send()?.disabled).toBe(false);
    await act(async () => send()?.click());
    expect(api.signalProbes.approve).toHaveBeenCalledWith({
      id: "p-1",
      message: "Oi, vocês atendem em Campinas?",
      phone: "11 91234-5678",
    });
  });

  it("says no credit was used when the number has no WhatsApp", async () => {
    api.signalProbes.approve.mockResolvedValue({ ok: false, error: "no_whatsapp" });
    const opened = await openProbe([probe]);
    await act(async () => button(opened, "Approve and send")?.click());
    expect(opened.querySelector('[role="alert"]')?.textContent).toContain("No credit was used");
  });

  it("shows when a bot answered, when a person did and that nothing was personal", async () => {
    const opened = await openProbe([
      {
        ...probe,
        status: "scored",
        score: {
          firstReplyMinutes: 0,
          replies: 2,
          quality: 2,
          followedUp: false,
          firstAutoReplySeconds: 3,
          firstHumanReplySeconds: 7800,
          automated: true,
          personalized: false,
          automationEvidence: "menu digite 1 em 3 s",
        },
        summary: "Bot com menu e humano genérico: bom prospect.",
      },
    ]);
    expect(opened.querySelector('[data-testid="probe-outcome"]')?.textContent).toBe(
      "Bot replied in 3 s · human in 2 h 10 min · not personalized · quality 2/5",
    );
    expect(opened.textContent).toContain("Automated service");
    expect(opened.textContent).toContain("menu digite 1 em 3 s");
  });

  it("shows what the company wrote, who wrote it, whether the service was good and whether it converts", async () => {
    const opened = await openProbe([
      {
        ...probe,
        status: "scored",
        replies: [
          {
            at: "2026-11-05T12:00:03.000Z",
            text: "Olá! Digite 1 para vendas.",
            secondsAfter: 3,
            automatic: true,
          },
          {
            at: "2026-11-05T12:10:00.000Z",
            text: "Posso te passar um orçamento?",
            secondsAfter: 600,
            automatic: false,
          },
        ],
        score: {
          firstReplyMinutes: 0,
          replies: 2,
          quality: 4,
          followedUp: false,
          firstAutoReplySeconds: 3,
          firstHumanReplySeconds: 600,
          automated: true,
          personalized: true,
          automationEvidence: "menu digite 1",
          automaticReplies: [0],
          verdict: "good",
          conversive: true,
        },
        summary: "Menu primeiro, depois ofereceu orçamento.",
      },
    ]);
    const replies = [...opened.querySelectorAll('ul[aria-label="Replies"] li')].map(
      (li) => li.textContent,
    );
    expect(replies).toEqual([
      "3 s · BotOlá! Digite 1 para vendas.",
      "10 min · PersonPosso te passar um orçamento?",
    ]);
    expect(opened.textContent).toContain("Good service");
    expect(opened.querySelector('[data-testid="probe-conversion"]')?.textContent).toContain(
      "Conversive",
    );
  });

  it("calls a service that only informs simple, not conversive", async () => {
    const opened = await openProbe([
      {
        ...probe,
        status: "scored",
        replies: [
          {
            at: "2026-11-05T12:20:00.000Z",
            text: "Temos sim.",
            secondsAfter: 1200,
            automatic: false,
          },
        ],
        score: {
          firstReplyMinutes: 20,
          replies: 1,
          quality: 2,
          followedUp: false,
          firstAutoReplySeconds: null,
          firstHumanReplySeconds: 1200,
          automated: false,
          personalized: false,
          automationEvidence: null,
          automaticReplies: [],
          verdict: "poor",
          conversive: false,
        },
        summary: "Respondeu seco, sem perguntar nada.",
      },
    ]);
    expect(opened.textContent).toContain("Poor service");
    expect(opened.querySelector('[data-testid="probe-conversion"]')?.textContent).toContain(
      "Simple",
    );
  });

  it("lets the person select specific accounts from their account list to monitor in a bot routine", async () => {
    api.routines.listForMentions.mockResolvedValue([{ botId: "b-1", routines: [] }]);
    api.bots.list.mockResolvedValue([
      { id: "b-1", name: "Orbe" },
      { id: "b-2", name: "Radar" },
    ]);
    api.accounts.list.mockResolvedValue([
      account("a-1", "Acme Logística", null, 0),
      account("a-2", "Beta Indústria", null, 0),
    ]);
    await mount();
    await open(container.querySelector('article[aria-label="Job openings"]'));
    const opened = dialog();
    if (!opened) throw new Error("dialog missing");

    // Pick a specific bot and switch from "All accounts" to "Specific accounts"
    const pickOption = async (label: string, optionText: string) => {
      const trigger = opened.querySelector<HTMLElement>(`[aria-label="${label}"]`);
      expect(trigger).not.toBeNull();
      await act(async () => trigger?.click());
      const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (el) => el.textContent?.trim() === optionText,
      );
      expect(option).not.toBeUndefined();
      await act(async () => option?.click());
    };

    // Every account is checked by default: a credit each, at most, on every run.
    const cost = () => opened.querySelector('[data-testid="signal-run-cost"]')?.textContent;
    expect(cost()).toBe("Up to 2 credits each run");

    await pickOption("Bot", "Radar");
    await pickOption("Accounts to monitor", "Specific accounts");
    expect(cost()).toBeUndefined();

    // Monitor stays disabled until at least one account is ticked
    expect(button(opened, "Monitor")?.hasAttribute("disabled")).toBe(true);
    const acmeCheckbox = opened.querySelector<HTMLElement>("#monitor-account-a-1");
    expect(acmeCheckbox).not.toBeNull();
    await act(async () => acmeCheckbox?.click());
    expect(button(opened, "Monitor")?.hasAttribute("disabled")).toBe(false);
    expect(cost()).toBe("Up to 1 credit each run");

    await act(async () => button(opened, "Monitor")?.click());
    expect(api.routines.create).toHaveBeenCalledTimes(1);
    const sent = api.routines.create.mock.calls[0]?.[0] as {
      botId: string;
      name: string;
      prompt: string;
      agentContext?: string;
    };
    expect(sent.botId).toBe("b-2");
    expect(sent.name).toBe("Signal · Vagas · Acme Logística");
    expect(sent.prompt).toContain("Acme Logística");
    expect(sent.prompt).not.toContain("a-1");
    expect(sent.agentContext).toContain('"a-1"');
    expect(sent.agentContext).not.toContain('"a-2"');
  });
});
