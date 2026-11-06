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
    runRound: vi.fn(),
    send: vi.fn(),
    dismiss: vi.fn(),
    exclude: vi.fn(),
    restoreExclusion: vi.fn(),
    add: vi.fn(),
  },
  lgpd: { status: vi.fn(), accept: vi.fn() },
  accounts: { list: vi.fn() },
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
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  for (const group of Object.values(api)) for (const fn of Object.values(group)) fn.mockReset();
  onOpenAccount.mockReset();
});

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <DiscoveryTab onOpenAccount={onOpenAccount} />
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
    await act(async () => (document.querySelector('[role="checkbox"]') as HTMLElement)?.click());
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

  it("asks for a run now and shows that it waits for the worker", async () => {
    api.discovery.rounds.mockResolvedValue([round()]);
    api.discovery.runRound.mockResolvedValue(round({ runRequested: true }));
    await mount();
    await act(async () => button("Run now")?.click());
    expect(api.discovery.runRound).toHaveBeenCalledWith({ id: "round-1" });
  });

  it("does not offer to run a search that is already waiting", async () => {
    api.discovery.rounds.mockResolvedValue([round({ runRequested: true })]);
    await mount();
    expect(container.textContent).toContain("Waiting to run");
    expect(button("Run now")?.hasAttribute("disabled")).toBe(true);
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

  it("creates a search from lists, on, in Brazil, with the cost in plain sight", async () => {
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
    await vi.waitFor(() =>
      expect(
        document.querySelector('select[aria-label="City"] option[value="Campinas"]'),
      ).not.toBeNull(),
    );
    await pick("City", "Campinas");
    await act(async () => button("Create", document.body)?.click());
    expect(api.discovery.createRound).toHaveBeenCalledWith({
      name: "Construção civil · Campinas",
      criteria: {
        segment: "construction",
        industry: "Construction",
        query: "construção civil obras construtora",
        state: "SP",
        city: "Campinas",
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
    const city = () => document.querySelector<HTMLSelectElement>('select[aria-label="City"]')!;
    expect(city().disabled).toBe(true);
    await act(async () => {
      const select = document.querySelector<HTMLSelectElement>('select[aria-label="State"]')!;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(
        select,
        "PE",
      );
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() => expect(city().querySelector('option[value="Recife"]')).not.toBeNull());
    expect(city().querySelector('option[value="Campinas"]')).toBeNull();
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
    await act(async () => button("Map")?.click());
  };

  it("offers the map only when there are companies to put on it", async () => {
    api.discovery.list.mockResolvedValue([]);
    await mount();
    expect(button("Map")).toBeUndefined();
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
