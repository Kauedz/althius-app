// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  discovery: {
    list: vi.fn(),
    exclusions: vi.fn(),
    locate: vi.fn(),
    rounds: vi.fn(),
    createRound: vi.fn(),
    updateRound: vi.fn(),
    deleteRound: vi.fn(),
    send: vi.fn(),
    dismiss: vi.fn(),
    exclude: vi.fn(),
    restoreExclusion: vi.fn(),
    add: vi.fn(),
  },
  lgpd: { status: vi.fn(), accept: vi.fn() },
  accounts: { list: vi.fn() },
  signalConnectors: { get: vi.fn() },
  crm: { destinations: vi.fn(), send: vi.fn() },
  bots: { list: vi.fn() },
  threads: { send: vi.fn() },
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

import { DiscoveryTab } from "./discovery-tab";

const candidate = (over: Record<string, unknown> = {}) => ({
  id: "cand-1",
  name: "Acme Cargas",
  domain: "acme.example",
  legalIdentifier: null,
  segment: "Logística",
  location: { city: "Recife", state: "PE", country: "BR", source: "manual" },
  reason: "Importa pelo porto de Suape",
  description: null,
  employees: 120,
  taxRegime: "presumido",
  source: "bot",
  status: "new",
  accountId: null,
  createdByBotId: "bot-1",
  createdByUserId: null,
  createdAt: "2026-11-06T12:00:00.000Z",
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const onOpenAccount = vi.fn();
const onOpenBot = vi.fn();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  api.discovery.list.mockResolvedValue([candidate()]);
  api.discovery.exclusions.mockResolvedValue([]);
  api.discovery.rounds.mockResolvedValue([]);
  api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: false });
  api.lgpd.accept.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
  api.accounts.list.mockResolvedValue([]);
  api.signalConnectors.get.mockResolvedValue({
    apify: false,
    apifyAvailable: true,
    whatsappProbe: false,
    canManage: true,
  });
  api.crm.destinations.mockResolvedValue([]);
  api.bots.list.mockResolvedValue([{ id: "bot-1", name: "Prospectora" }]);
  api.threads.send.mockResolvedValue({});
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  for (const group of Object.values(api)) for (const fn of Object.values(group)) fn.mockReset();
  onOpenAccount.mockReset();
  onOpenBot.mockReset();
});

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <DiscoveryTab onOpenAccount={onOpenAccount} onOpenBot={onOpenBot} />
      </QueryClientProvider>,
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

const button = (label: string, within: ParentNode = container) =>
  [...within.querySelectorAll("button")].find((item) => item.textContent === label);
const dialog = () => document.querySelector('[role="dialog"]');

describe("DiscoveryTab", () => {
  it("lists each proposed company with its segment, place and why, and no person", async () => {
    await mount();
    const text = container.textContent ?? "";
    expect(text).toContain("Acme Cargas");
    expect(text).toContain("acme.example");
    expect(text).toContain("Logística");
    expect(text).toContain("Recife - PE");
    expect(text).toContain("Importa pelo porto de Suape");
    expect(text).toContain("120");
    expect(text).toContain("Lucro presumido");
  });

  it("says there is no address instead of dropping the company", async () => {
    api.discovery.list.mockResolvedValue([candidate({ location: null })]);
    await mount();
    expect(container.textContent).toContain("Acme Cargas");
    expect(container.textContent).toContain("No address");
  });

  it("says there is nothing to review when the list is empty", async () => {
    api.discovery.list.mockResolvedValue([]);
    await mount();
    expect(container.textContent).toContain("No companies to review");
  });

  it("asks for the term before sending, and does nothing until the person agrees", async () => {
    await mount();
    await act(async () => button("Send to Accounts")?.click());
    expect(dialog()).not.toBeNull();
    expect(api.discovery.send).not.toHaveBeenCalled();
    await act(async () => button("Cancel", document.body)?.click());
    expect(api.discovery.send).not.toHaveBeenCalled();
    expect(api.lgpd.accept).not.toHaveBeenCalled();
  });

  it("records the agreement, then sends, and opens the new account", async () => {
    api.discovery.send.mockResolvedValue({ accountId: "acc-9" });
    await mount();
    await act(async () => button("Send to Accounts")?.click());
    await act(async () => button("Agree", document.body)?.click());
    expect(api.lgpd.accept).toHaveBeenCalledWith({ kind: "discovery_send", remember: false });
    expect(api.discovery.send).toHaveBeenCalledWith({ id: "cand-1" });
    expect(onOpenAccount).toHaveBeenCalledWith("acc-9");
  });

  it("remembers the choice not to be shown the term again", async () => {
    api.discovery.send.mockResolvedValue({ accountId: "acc-9" });
    await mount();
    await act(async () => button("Send to Accounts")?.click());
    await act(async () =>
      (document.querySelector('[role="dialog"] [role="checkbox"]') as HTMLElement)?.click(),
    );
    await act(async () => button("Agree", document.body)?.click());
    expect(api.lgpd.accept).toHaveBeenCalledWith({ kind: "discovery_send", remember: true });
  });

  it("sends straight away once the person asked not to be shown the term again", async () => {
    api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
    api.discovery.send.mockResolvedValue({ accountId: "acc-9" });
    await mount();
    await act(async () => button("Send to Accounts")?.click());
    expect(dialog()).toBeNull();
    expect(api.discovery.send).toHaveBeenCalledWith({ id: "cand-1" });
    expect(onOpenAccount).toHaveBeenCalledWith("acc-9");
  });

  it("asks again when the server says the term changed", async () => {
    api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
    api.discovery.send.mockRejectedValue(
      Object.assign(new Error("LGPD_ACCEPTANCE_REQUIRED"), { code: "FORBIDDEN" }),
    );
    await mount();
    await act(async () => button("Send to Accounts")?.click());
    expect(dialog()).not.toBeNull();
    expect(onOpenAccount).not.toHaveBeenCalled();
  });

  it("dismisses and excludes a company", async () => {
    api.discovery.dismiss.mockResolvedValue({ ok: true });
    api.discovery.exclude.mockResolvedValue({ ok: true });
    await mount();
    await act(async () => button("Dismiss")?.click());
    expect(api.discovery.dismiss).toHaveBeenCalledWith({ id: "cand-1" });
    await act(async () => button("Exclude")?.click());
    expect(api.discovery.exclude).toHaveBeenCalledWith({ id: "cand-1" });
  });

  it("says so when a decision fails", async () => {
    api.discovery.exclude.mockRejectedValue(new Error("Add the site or the CNPJ first"));
    await mount();
    await act(async () => button("Exclude")?.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't do that. Try again.",
    );
  });

  it("lists what was excluded and lets it be allowed again", async () => {
    api.discovery.exclusions.mockResolvedValue([
      {
        id: "ex-1",
        name: "Beta",
        domain: "beta.example",
        cnpjRoot: null,
        createdAt: "2026-11-06T12:00:00.000Z",
      },
    ]);
    api.discovery.restoreExclusion.mockResolvedValue({ ok: true });
    await mount();
    expect(container.textContent).toContain("Excluded · 1");
    expect(container.textContent).toContain("Beta");
    await act(async () => button("Allow again")?.click());
    expect(api.discovery.restoreExclusion).toHaveBeenCalledWith({ id: "ex-1" });
  });
});

const round = (over: Record<string, unknown> = {}) => ({
  id: "round-1",
  name: "Logística PE",
  criteria: { query: "transportadoras", state: "PE", country: "BR" },
  frequency: "daily",
  maxResults: 10,
  enabled: true,
  nextRunAt: null,
  lastRunAt: "2026-11-06T12:00:00.000Z",
  lastRunStatus: "ok",
  lastRunFound: 4,
  runRequested: false,
  createdByBotId: null,
  createdAt: "2026-11-06T10:00:00.000Z",
  ...over,
});

describe("the searches of Discovery", () => {
  it("lists each search with what it looks for, how often and how the last run went", async () => {
    api.discovery.rounds.mockResolvedValue([round()]);
    await mount();
    const text = container.textContent ?? "";
    expect(text).toContain("Logística PE");
    expect(text).toContain("transportadoras · PE · Once a day");
    expect(text).toContain("Last run: 4 new companies");
  });

  it("says plainly when a search cannot run: no credits, no key, a failure", async () => {
    api.discovery.rounds.mockResolvedValue([
      round({ id: "a", name: "A", lastRunStatus: "no_credits" }),
      round({ id: "b", name: "B", lastRunStatus: "no_key" }),
      round({ id: "c", name: "C", lastRunStatus: "error" }),
    ]);
    await mount();
    const text = container.textContent ?? "";
    expect(text).toContain("Out of credits");
    expect(text).toContain("Search service not set up");
    expect(text).toContain("Last run failed");
  });

  it("offers to create one when there is none", async () => {
    await mount();
    expect(container.textContent).toContain("No searches yet");
    expect(button("New search")).toBeDefined();
  });

  it("hands a search to a bot to run, and goes to the chat: it is never run from this screen", async () => {
    api.discovery.rounds.mockResolvedValue([round()]);
    await mount();
    expect(button("Run now")).toBeUndefined();
    const select = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Run Logística PE with a bot"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(
        select,
        "bot-1",
      );
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(api.threads.send).toHaveBeenCalledWith(
      expect.objectContaining({
        botId: "bot-1",
        text: expect.stringContaining("Run the company search “Logística PE”"),
      }),
    );
    expect(onOpenBot).toHaveBeenCalledWith("bot-1");
  });

  it("does not offer to run a search that is already waiting", async () => {
    api.discovery.rounds.mockResolvedValue([round({ runRequested: true })]);
    await mount();
    expect(container.textContent).toContain("Waiting to run");
    expect(
      container
        .querySelector<HTMLSelectElement>('select[aria-label="Run Logística PE with a bot"]')
        ?.hasAttribute("disabled"),
    ).toBe(true);
  });

  it("says what an automatic search costs a day where it is turned on", async () => {
    api.discovery.rounds.mockResolvedValue([
      round({ id: "a", name: "A", frequency: "daily" }),
      round({ id: "b", name: "B", frequency: "twice_daily" }),
      round({ id: "c", name: "C", frequency: "manual" }),
    ]);
    await mount();
    const text = container.textContent ?? "";
    expect(text).toContain("about 3 credits a day");
    expect(text).toContain("about 6 credits a day");
    expect(text.match(/credits a day/g)).toHaveLength(2);
  });

  it("turns a search on and off", async () => {
    api.discovery.rounds.mockResolvedValue([round({ enabled: false })]);
    api.discovery.updateRound.mockResolvedValue(round());
    await mount();
    await act(async () =>
      (container.querySelector('[aria-label="Turn on Logística PE"]') as HTMLElement)?.click(),
    );
    expect(api.discovery.updateRound).toHaveBeenCalledWith({ id: "round-1", enabled: true });
  });

  it("deletes a search", async () => {
    api.discovery.rounds.mockResolvedValue([round()]);
    api.discovery.deleteRound.mockResolvedValue({ ok: true });
    await mount();
    await act(async () =>
      (container.querySelector('[aria-label="Delete Logística PE"]') as HTMLElement)?.click(),
    );
    expect(api.discovery.deleteRound).toHaveBeenCalledWith({ id: "round-1" });
  });

  it("creates a search from lists, with several cities of a state, on, with the cost in plain sight", async () => {
    api.discovery.createRound.mockResolvedValue(round());
    await mount();
    await act(async () => button("New search")?.click());
    expect(document.body.textContent).toContain("Each run costs 3 credits");
    const pick = async (label: string, value: string) =>
      act(async () => {
        const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(
          select,
          value,
        );
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
    await pick("What the companies do", "construction");
    await pick("State", "SP");
    await vi.waitFor(() => expect(document.querySelector("#city-Campinas")).not.toBeNull());
    await act(async () => (document.querySelector("#city-Campinas") as HTMLElement).click());
    await act(async () => (document.querySelector("#city-Sorocaba") as HTMLElement).click());
    await act(async () => button("Create", document.body)?.click());
    expect(api.discovery.createRound).toHaveBeenCalledWith({
      name: "Construção civil · Campinas, Sorocaba",
      criteria: {
        segment: "construction",
        industry: "Construction",
        query: "construção civil obras construtora",
        state: "SP",
        cities: ["Campinas", "Sorocaba"],
        country: "BR",
      },
      frequency: "manual",
      maxResults: 10,
      enabled: true,
    });
  });

  it("offers only the cities of the chosen state, and none before a state is chosen", async () => {
    await mount();
    await act(async () => button("New search")?.click());
    const search = () => document.querySelector('input[aria-label="Search cities"]');
    expect(search()).toBeNull();
    await act(async () => {
      const select = document.querySelector<HTMLSelectElement>('select[aria-label="State"]')!;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(
        select,
        "PE",
      );
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() => expect(document.querySelector("#city-Recife")).not.toBeNull());
    expect(document.querySelector("#city-Campinas")).toBeNull();
  });

  it("sends the size, the tax regimes and the source the person picked", async () => {
    api.signalConnectors.get.mockResolvedValue({
      apify: true,
      apifyAvailable: true,
      whatsappProbe: false,
      canManage: true,
    });
    api.discovery.createRound.mockResolvedValue(round());
    await mount();
    await act(async () => button("New search")?.click());
    const typeInto = async (label: string, value: string) =>
      act(async () => {
        const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
          input,
          value,
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const pick = async (label: string, value: string) =>
      act(async () => {
        const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(
          select,
          value,
        );
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
    await pick("What the companies do", "logistics");
    await typeInto("Employees from", "50");
    await typeInto("Employees up to", "500");
    await act(async () => (document.querySelector("#regime-simples") as HTMLElement).click());
    await act(async () => (document.querySelector("#regime-real") as HTMLElement).click());
    await pick("Where to look", "apify");
    expect(document.body.textContent).not.toContain("Each run costs");
    await act(async () => button("Create", document.body)?.click());
    expect(api.discovery.createRound).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: expect.objectContaining({
          employeesMin: 50,
          employeesMax: 500,
          taxRegimes: ["simples", "real"],
          via: "apify",
        }),
      }),
    );
  });

  it("does not let a search go to Apify while it is not connected", async () => {
    await mount();
    await act(async () => button("New search")?.click());
    const option = document.querySelector<HTMLOptionElement>(
      'select[aria-label="Where to look"] option[value="apify"]',
    )!;
    expect(option.disabled).toBe(true);
    expect(option.textContent).toBe("Apify (not connected)");
  });

  it("says where the companies were lost when a search finds nothing new", async () => {
    api.discovery.rounds.mockResolvedValue([
      round({
        id: "a",
        name: "A",
        lastRunStatus: "empty",
        lastRunFound: 0,
        lastRunStats: { returned: 0, named: 0, inPlace: 0, added: 0 },
      }),
      round({
        id: "b",
        name: "B",
        lastRunStatus: "empty",
        lastRunFound: 0,
        lastRunStats: { returned: 8, named: 8, inPlace: 0, added: 0 },
      }),
      round({
        id: "c",
        name: "C",
        lastRunStatus: "ok",
        lastRunFound: 0,
        lastRunStats: { returned: 6, named: 6, inPlace: 6, added: 0 },
      }),
    ]);
    await mount();
    const text = container.textContent ?? "";
    expect(text).toContain("Nothing found: the service returned no companies");
    expect(text).toContain("Nothing found: 8 returned, none in the chosen place");
    expect(text).toContain("Nothing new: all 6 found were already known");
  });

  it("keeps Create off until the search describes the companies", async () => {
    await mount();
    await act(async () => button("New search")?.click());
    expect(button("Create", document.body)?.hasAttribute("disabled")).toBe(true);
  });
});

describe("the map of the companies found", () => {
  const two = [
    candidate({ id: "c1", name: "Acme Cargas" }),
    candidate({
      id: "c2",
      name: "Beta Obras",
      domain: "beta.example",
      location: { city: "Santos", state: "SP", country: "BR", source: "manual" },
    }),
    candidate({ id: "c3", name: "Gama Sem Lugar", domain: "gama.example", location: null }),
    candidate({
      id: "c4",
      name: "Delta Recife",
      domain: "delta.example",
      location: { city: "Olinda", state: "PE", country: "BR", source: "manual" },
    }),
  ];
  const showMap = async () => {
    api.discovery.list.mockResolvedValue(two);
    await mount();
  };

  it("does not show the map when there are no companies to review", async () => {
    api.discovery.list.mockResolvedValue([]);
    await mount();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("shows the map above the list when companies exist", async () => {
    await showMap();
    const map = container.querySelector('svg[aria-label="Map of the companies found"]')!;
    const table = container.querySelector("table")!;
    expect(map.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows who is in a state, with each city, when the pointer is over it", async () => {
    await showMap();
    const pe = container.querySelector('[aria-label="PE: 2 companies"]')!;
    await act(async () => pe.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    const card = container.querySelector('[role="tooltip"]');
    expect(card?.textContent).toContain("Pernambuco");
    expect(card?.textContent).toContain("Acme Cargas");
    expect(card?.textContent).toContain("Recife");
    expect(card?.textContent).toContain("Olinda");
    await act(async () => pe.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })));
    expect(container.querySelector('[role="tooltip"]')).toBeNull();
  });

  it("puts a count on each state where companies are", async () => {
    await showMap();
    expect(container.querySelector('[aria-label="PE: 2 companies"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="SP: 1 company"]')).not.toBeNull();
    expect(container.querySelector('svg[aria-label="Map of the companies found"]')).not.toBeNull();
  });

  it("filters the list to a state when it is picked, and back again", async () => {
    await showMap();
    await act(async () =>
      container
        .querySelector('[aria-label="SP: 1 company"]')
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true })),
    );
    expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(container.textContent).toContain("Beta Obras");
    await act(async () =>
      container
        .querySelector('[aria-label="SP: 1 company"]')
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true })),
    );
    expect(container.querySelectorAll("tbody tr")).toHaveLength(4);
  });

  it("keeps a company with no place in its own box, never left out", async () => {
    await showMap();
    expect(container.textContent).toContain("No location · 1");
    expect(container.textContent).toContain("Gama Sem Lugar");
    expect(container.querySelector('input[aria-label="CEP of Gama Sem Lugar"]')).not.toBeNull();
  });

  it("puts a company on the map once its CEP is added", async () => {
    api.discovery.locate.mockResolvedValue({});
    await showMap();
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="CEP of Gama Sem Lugar"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "50000-000",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Add CEP")?.click());
    expect(api.discovery.locate).toHaveBeenCalledWith({ id: "c3", postalCode: "50000-000" });
  });

  it("says so when the CEP is unknown", async () => {
    api.discovery.locate.mockRejectedValue(new Error("No address found"));
    await showMap();
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="CEP of Gama Sem Lugar"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "00000000",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Add CEP")?.click());
    expect(container.textContent).toContain("No address found for this CEP.");
  });
});

describe("the list in the layout of Accounts", () => {
  const three = [
    candidate({ id: "c1", name: "Acme Cargas" }),
    candidate({ id: "c2", name: "Beta Obras", domain: "beta.example" }),
    candidate({ id: "c3", name: "Gama Sul", domain: "gama.example" }),
  ];
  const tick = async (name: string) =>
    act(async () =>
      (container.querySelector(`[aria-label="Select ${name}"]`) as HTMLElement)?.click(),
    );

  it("links the site of each company", async () => {
    await mount();
    const link = container.querySelector<HTMLAnchorElement>('a[href="https://acme.example"]');
    expect(link?.target).toBe("_blank");
    expect(link?.rel).toContain("noopener");
  });

  it("sends only the companies that were ticked, after one agreement", async () => {
    api.discovery.list.mockResolvedValue(three);
    api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
    api.discovery.send.mockResolvedValue({ accountId: "acc-1" });
    await mount();
    await tick("Acme Cargas");
    await tick("Gama Sul");
    expect(container.textContent).toContain("2 selected");
    await act(async () =>
      button("Send to Accounts", container.querySelector("div.flex-wrap")!)?.click(),
    );
    expect(api.discovery.send.mock.calls.map(([input]) => input.id)).toEqual(["c1", "c3"]);
    // Several sent together stay on the list instead of jumping to one account.
    expect(onOpenAccount).not.toHaveBeenCalled();
  });

  it("selects every company shown, and dismisses them together", async () => {
    api.discovery.list.mockResolvedValue(three);
    api.discovery.dismiss.mockResolvedValue({ ok: true });
    await mount();
    await act(async () =>
      (container.querySelector('[aria-label="Select all"]') as HTMLElement).click(),
    );
    expect(container.textContent).toContain("3 selected");
    const bar = container.querySelector("div.flex-wrap")!;
    await act(async () => button("Dismiss", bar)?.click());
    expect(api.discovery.dismiss).toHaveBeenCalledTimes(3);
  });

  it("opens the page of a company, where it can be sent or dropped", async () => {
    api.discovery.dismiss.mockResolvedValue({ ok: true });
    await mount();
    await act(async () => button("Acme Cargas")?.click());
    expect(container.querySelector("h2")?.textContent).toBe("Acme Cargas");
    expect(container.querySelector("table")).toBeNull();
    expect(container.textContent).toContain("Lucro presumido");
    await act(async () => button("Dismiss")?.click());
    expect(api.discovery.dismiss).toHaveBeenCalledWith({ id: "cand-1" });
    expect(container.querySelector("h2")).toBeNull();
  });

  it("goes back from a company to the list", async () => {
    await mount();
    await act(async () => button("Acme Cargas")?.click());
    await act(async () => button("Back")?.click());
    expect(container.querySelector("table")).not.toBeNull();
  });
});

describe("searching by signal", () => {
  const fieldValue = async (selector: string, value: string, kind: "select" | "input" = "select") =>
    act(async () => {
      const el = document.querySelector<HTMLSelectElement | HTMLInputElement>(selector)!;
      const proto = kind === "select" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event(kind === "select" ? "change" : "input", { bubbles: true }));
    });

  it("lists only the signals that have a recipe to find companies today", async () => {
    await mount();
    await act(async () => button("New search")?.click());
    const options = [
      ...document.querySelectorAll<HTMLOptionElement>('select[aria-label="Signal"] option'),
    ].map((option) => option.textContent);
    expect(options).toEqual(["Any signal", "Abertura de vagas"]);
  });

  it("asks which roles to look for once a signal is chosen, and needs at least one", async () => {
    await mount();
    await act(async () => button("New search")?.click());
    expect(document.body.textContent).not.toContain("Roles to look for");
    await fieldValue('select[aria-label="Signal"]', "abertura-de-vagas");
    expect(document.body.textContent).toContain("Roles to look for");
    expect(document.body.textContent).toContain("Analista de comércio exterior");
    expect(button("Create", document.body)?.hasAttribute("disabled")).toBe(true);
  });

  it("creates a search for the signal and the chosen roles, with no segment needed", async () => {
    api.discovery.createRound.mockResolvedValue(round());
    await mount();
    await act(async () => button("New search")?.click());
    await fieldValue('select[aria-label="Signal"]', "abertura-de-vagas");
    await act(async () =>
      (document.getElementById("role-Analista de comércio exterior") as HTMLElement)?.click(),
    );
    await act(async () => button("Create", document.body)?.click());
    expect(api.discovery.createRound).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Abertura de vagas",
        criteria: expect.objectContaining({
          signal: "abertura-de-vagas",
          jobRoles: ["Analista de comércio exterior"],
          country: "BR",
        }),
        enabled: true,
      }),
    );
  });

  it("shows the signal that brought a company, as a link with its age, newest first", async () => {
    const days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    api.discovery.list.mockResolvedValue([
      candidate({
        id: "old",
        name: "Antiga",
        domain: "antiga.example",
        evidence: {
          typeId: "abertura-de-vagas",
          phrase: "Vaga antiga",
          source: "vagas",
          url: "https://jobs.example/old",
          publishedAt: days(9),
        },
      }),
      candidate({
        id: "new",
        name: "Recente",
        domain: "recente.example",
        evidence: {
          typeId: "abertura-de-vagas",
          phrase: "Vaga nova",
          source: "vagas",
          url: "https://jobs.example/new",
          publishedAt: days(1),
        },
      }),
    ]);
    await mount();
    const names = [...container.querySelectorAll("tbody tr")].map((row) => row.textContent ?? "");
    expect(names[0]).toContain("Recente");
    expect(names[0]).toContain("yesterday");
    expect(names[1]).toContain("9 days ago");
    const link = container.querySelector<HTMLAnchorElement>('a[href="https://jobs.example/new"]');
    expect(link?.textContent).toBe("Vaga nova");
    expect(link?.getAttribute("rel")).toContain("noreferrer");
  });

  it("opens the new search already on the signal it came from", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <DiscoveryTab
            onOpenAccount={onOpenAccount}
            onOpenBot={onOpenBot}
            initialSignal="abertura-de-vagas"
          />
        </QueryClientProvider>,
      ),
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.querySelector<HTMLSelectElement>('select[aria-label="Signal"]')?.value).toBe(
      "abertura-de-vagas",
    );
    expect(document.body.textContent).toContain("Roles to look for");
  });
});
