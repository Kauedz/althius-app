// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chooseOption,
  closeMenu,
  openOption,
  optionValues,
  selectedValue,
  selectTrigger,
} from "../../lib/select-test-utils";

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
    addByCnpj: vi.fn(),
    registryBase: vi.fn(),
    runRound: vi.fn(),
  },
  lgpd: { status: vi.fn(), accept: vi.fn() },
  accounts: { list: vi.fn() },
  signalConnectors: { get: vi.fn() },
  crm: { destinations: vi.fn(), send: vi.fn() },
  bots: { list: vi.fn() },
  threads: {
    send: vi.fn(),
    get: vi.fn(),
    head: vi.fn(),
    subscribe: vi.fn(),
    answer: vi.fn(),
    followUp: vi.fn(),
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
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});
/** The map library needs WebGL; this stand-in puts each pin in the page so it can be pointed at and clicked. */
vi.mock("maplibre-gl", () => {
  class FakeMap {
    container: HTMLElement;
    constructor(options: { container: HTMLElement }) {
      this.container = options.container;
    }
    addControl() {}
    remove() {}
    setStyle() {}
    fitBounds() {}
    flyTo() {}
    on() {}
    project() {
      return { x: 300, y: 400 };
    }
  }
  class Marker {
    element: HTMLElement;
    constructor(options: { element: HTMLElement }) {
      this.element = options.element;
    }
    setLngLat() {
      return this;
    }
    addTo(map: FakeMap) {
      map.container.append(this.element);
      return this;
    }
    remove() {
      this.element.remove();
    }
    getElement() {
      return this.element;
    }
  }
  class LngLatBounds {
    extend() {
      return this;
    }
  }
  class NavigationControl {}
  return { Map: FakeMap, Marker, LngLatBounds, NavigationControl, setWorkerUrl: () => {} };
});

import { DiscoveryTab } from "./discovery-tab";

const candidate = (over: Record<string, unknown> = {}) => ({
  id: "cand-1",
  name: "Acme Cargas",
  domain: "acme.example",
  legalIdentifier: null,
  segment: "Logística",
  location: {
    street: "Av. Recife",
    number: "100",
    city: "Recife",
    state: "PE",
    country: "BR",
    latitude: -8.05,
    longitude: -34.9,
    source: "manual",
  },
  reason: "Importa pelo porto de Suape",
  description: null,
  employees: 120,
  taxRegime: "presumido",
  profile: {
    rating: 4.6,
    reviews: 87,
    phone: "(81) 3333-4444",
    size: "epp",
    cnae: { code: "4930202", description: "Transporte rodoviário de carga" },
  },
  source: "bot",
  status: "new",
  accountId: null,
  createdByBotId: "bot-1",
  createdByUserId: null,
  createdAt: "2026-11-06T12:00:00.000Z",
  ...over,
});

/** The chat with the bot a search went to: an older line, the search, and the bot at work on it. */
const thread = (status = "running") => ({
  threadId: "thread-1",
  cursor: 6,
  olderCursor: null,
  botId: "bot-1",
  messages: [
    {
      id: "m-old",
      threadId: "thread-1",
      seq: 3,
      role: "bot",
      blocks: [{ kind: "text", text: "An older conversation" }],
      createdAt: "2026-11-06T11:00:00.000Z",
    },
    {
      id: "m-search",
      threadId: "thread-1",
      seq: 5,
      role: "user",
      blocks: [{ kind: "text", text: "Search: 10 companies" }],
      createdAt: "2026-11-06T12:00:00.000Z",
    },
    {
      id: "m-reply",
      threadId: "thread-1",
      seq: 6,
      role: "bot",
      runId: "run-1",
      blocks: [{ kind: "text", text: "Found 4 so far" }],
      createdAt: "2026-11-06T12:01:00.000Z",
    },
  ],
  run: { id: "run-1", status },
});

let container: HTMLDivElement;
let root: Root;
const onOpenAccount = vi.fn();
const onOpenBot = vi.fn();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  if (typeof window.matchMedia !== "function") {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({
        matches: false,
        media: "",
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  api.discovery.list.mockResolvedValue([candidate()]);
  api.discovery.exclusions.mockResolvedValue([]);
  api.discovery.rounds.mockResolvedValue([]);
  api.discovery.createRound.mockResolvedValue({ id: "round-created" });
  api.discovery.runRound.mockResolvedValue({ id: "round-created", runRequested: true });
  api.discovery.registryBase.mockResolvedValue({ states: [] });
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
  api.threads.send.mockResolvedValue({ taskId: "task-1", runId: "run-1", seq: 5 });
  api.threads.get.mockResolvedValue(thread());
  api.threads.head.mockResolvedValue({ threadId: "thread-1", cursor: 6 });
  // The live feed stays open and quiet; each test reads the chat as it stands.
  api.threads.subscribe.mockReturnValue(new Promise(() => {}));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  for (const group of Object.values(api)) for (const fn of Object.values(group)) fn.mockReset();
  onOpenAccount.mockReset();
  onOpenBot.mockReset();
});

async function mount(initialSignal?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <DiscoveryTab
            onOpenAccount={onOpenAccount}
            onOpenBot={onOpenBot}
            initialSignal={initialSignal}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

const button = (label: string, within: ParentNode = container) =>
  [...within.querySelectorAll("button")].find((item) => item.textContent === label);
const dialog = () => document.querySelector('[role="dialog"]');
/** Opens the saved searches, behind the bookmark at the top of the filters. */
const openSaved = async () =>
  act(async () =>
    container.querySelector<HTMLElement>('button[aria-label="Saved searches"]')?.click(),
  );
/** Saves the choices made, from the saved searches. */
const saveSearch = async () => {
  await openSaved();
  await act(async () => button("Save search", document.body)?.click());
};
/** Opens the search at the top of the filters and starts it. */
const startSearch = async () => {
  await act(async () => (button("Search companies") ?? button("Buscar"))?.click());
  await act(async () =>
    (
      button("Start search", document.body) ??
      document.body.querySelector<HTMLElement>('[data-testid="discovery-confirm-search"]')
    )?.click(),
  );
};
async function openMap() {
  await act(async () => button("View on map")?.click());
}

/** Opens Customize filters and explicitly delegates the search to a bot beside the map. */
const startSearchWithBot = async () => {
  await act(async () =>
    (
      container.querySelector<HTMLElement>('button[aria-label="Customize filters"]') ??
      container.querySelector<HTMLElement>('button[aria-label="More filters"]')
    )?.click(),
  );
  await act(async () => button("Run with bot", document.body)?.click());
};
const dock = () => container.querySelector('section[aria-label="Prospectora"]');
const panel = () => container.querySelector('section[aria-label="Companies found"]');
const pick = chooseOption;
const typeInto = async (label: string, value: string) =>
  act(async () => {
    const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const click = async (selector: string) =>
  act(async () => (document.querySelector(selector) as HTMLElement | null)?.click());
/** Drags one end of a range to a place, the way the keyboard and the pointer both end up: by changing its value. */
const drag = async (range: string, thumb: "From" | "Until", value: number) =>
  act(async () => {
    const input = document.querySelector<HTMLInputElement>(
      `[aria-label="${range}"] input[aria-label="${thumb}"]`,
    );
    if (!input) throw new Error(`Missing ${thumb} of ${range}`);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      input,
      String(value),
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
/** Opens a company from the list, as a person would. */
const open = async (name: string) =>
  act(async () =>
    [...panel()!.querySelectorAll<HTMLElement>("tbody tr")]
      .find((row) => row.textContent?.includes(name))
      ?.click(),
  );

describe("the companies found", () => {
  it("lists each company in the accounts table, with its segment and last signal", async () => {
    await mount();
    const text = panel()?.textContent ?? "";
    expect(text).toContain("1 company");
    expect(text).toContain("Company");
    expect(text).toContain("Segment");
    expect(text).toContain("Last signal");
    expect(text).toContain("Logística");
    expect(text).toContain("Acme Cargas");
    expect(text).toContain("Importa pelo porto de Suape");
    expect(text).not.toContain("4.6");
    expect(text).not.toContain("Recife - PE");
  });

  it("shows the map category in the Segment column", async () => {
    api.discovery.list.mockResolvedValue([
      candidate({ id: "a", name: "A", profile: { category: "Construtora" } }),
      candidate({ id: "b", name: "B", profile: { category: "Transportadora" } }),
      candidate({ id: "c", name: "C", profile: { category: "Transportadora" } }),
    ]);
    await mount();
    const text = panel()?.textContent ?? "";
    expect(text).toContain("Construtora");
    expect(text).toContain("Transportadora");
    expect(panel()?.querySelector('[data-slot="collapsible-trigger"]')).toBeNull();
  });

  it("opens one with all that is known of it: address, Google Maps, phone, CNAE, size", async () => {
    api.discovery.list.mockResolvedValue([
      candidate({
        profile: {
          ...candidate().profile,
          mapsUrl: "https://www.google.com/maps/place/?q=place_id:abc",
          capital: 50000,
          partners: 2,
        },
      }),
    ]);
    await mount();
    await open("Acme Cargas");
    const text = container.textContent ?? "";
    expect(container.querySelector("h2")?.textContent).toBe("Acme Cargas");
    expect(text).toContain("Av. Recife, 100 · Recife - PE");
    expect(text).toContain("(81) 3333-4444");
    expect(text).toContain("4930-2/02 Transporte rodoviário de carga");
    expect(text).toContain("Small (EPP)");
    expect(text).toContain("Lucro presumido");
    expect(text).toContain("Importa pelo porto de Suape");
    expect(
      container.querySelector('a[href="https://www.google.com/maps/place/?q=place_id:abc"]'),
    ).not.toBeNull();
    const site = container.querySelector<HTMLAnchorElement>('a[href="https://acme.example"]');
    expect(site?.target).toBe("_blank");
    expect(site?.rel).toContain("noopener");
  });

  it("shows every registry fact a search can ask for, so what was segmented is seen on the company", async () => {
    api.discovery.list.mockResolvedValue([
      candidate({
        legalIdentifier: "11222333000181",
        profile: {
          ...candidate().profile,
          secondaryCnaes: [{ code: "5211701", description: "Armazéns gerais" }],
          branch: "filial",
          openedAt: "2015-03-02",
          simples: true,
          mei: false,
          registryStatus: "ATIVA",
        },
      }),
    ]);
    await mount();
    await open("Acme Cargas");
    const text = container.textContent ?? "";
    expect(text).toContain("11.222.333/0001-81");
    expect(text).toContain("5211-7/01 Armazéns gerais");
    expect(text).toContain("Branch");
    expect(text).toContain("R$ 360 thousand to R$ 4.8 million a year");
    expect(text).toContain("Mar 2, 2015");
    expect(text).toContain("ATIVA");
  });

  it("finds a company straight by its CNPJ and opens it", async () => {
    api.discovery.addByCnpj.mockResolvedValue({
      result: "added",
      candidate: candidate({ id: "cand-9", name: "Gama Grãos" }),
    });
    api.discovery.list
      .mockResolvedValueOnce([])
      .mockResolvedValue([candidate({ id: "cand-9", name: "Gama Grãos" })]);
    await mount();
    expect(button("Find")?.hasAttribute("disabled")).toBe(true);
    await typeInto("Find by CNPJ", "11.222.333/0001-81");
    await act(async () => button("Find")?.click());
    expect(api.discovery.addByCnpj).toHaveBeenCalledWith({ cnpj: "11222333000181" });
    await vi.waitFor(() => expect(container.querySelector("h2")?.textContent).toBe("Gama Grãos"));
  });

  it("says so when the registry knows no company by that CNPJ", async () => {
    api.discovery.addByCnpj.mockRejectedValue(new Error("No company found for this CNPJ."));
    await mount();
    await typeInto("Find by CNPJ", "11222333000181");
    await act(async () => button("Find")?.click());
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "No company found for this CNPJ.",
    );
  });

  it("goes back from a company to the list", async () => {
    await mount();
    await open("Acme Cargas");
    await act(async () => button("Back")?.click());
    expect(panel()).not.toBeNull();
  });

  it("says there is nothing to review when the list is empty, with the map still there", async () => {
    api.discovery.list.mockResolvedValue([]);
    await mount();
    await openMap();
    expect(container.textContent).toContain("No companies to review");
    expect(
      container.querySelector('section[aria-label="Map of the companies found"]'),
    ).not.toBeNull();
  });

  it("asks for the term before sending, and does nothing until the person agrees", async () => {
    await mount();
    await open("Acme Cargas");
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
    await open("Acme Cargas");
    await act(async () => button("Send to Accounts")?.click());
    await act(async () => button("Agree", document.body)?.click());
    expect(api.lgpd.accept).toHaveBeenCalledWith({ kind: "discovery_send", remember: false });
    expect(api.discovery.send).toHaveBeenCalledWith({ id: "cand-1" });
    expect(onOpenAccount).toHaveBeenCalledWith("acc-9");
  });

  it("remembers the choice not to be shown the term again", async () => {
    api.discovery.send.mockResolvedValue({ accountId: "acc-9" });
    await mount();
    await open("Acme Cargas");
    await act(async () => button("Send to Accounts")?.click());
    await click('[role="dialog"] [role="checkbox"]');
    await act(async () => button("Agree", document.body)?.click());
    expect(api.lgpd.accept).toHaveBeenCalledWith({ kind: "discovery_send", remember: true });
  });

  it("sends straight away once the person asked not to be shown the term again", async () => {
    api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
    api.discovery.send.mockResolvedValue({ accountId: "acc-9" });
    await mount();
    await open("Acme Cargas");
    await act(async () => button("Send to Accounts")?.click());
    expect(dialog()).toBeNull();
    expect(api.discovery.send).toHaveBeenCalledWith({ id: "cand-1" });
  });

  it("asks again when the server says the term changed", async () => {
    api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
    api.discovery.send.mockRejectedValue(
      Object.assign(new Error("LGPD_ACCEPTANCE_REQUIRED"), { code: "FORBIDDEN" }),
    );
    await mount();
    await open("Acme Cargas");
    await act(async () => button("Send to Accounts")?.click());
    expect(dialog()).not.toBeNull();
    expect(onOpenAccount).not.toHaveBeenCalled();
  });

  it("dismisses and excludes a company", async () => {
    api.discovery.dismiss.mockResolvedValue({ ok: true });
    api.discovery.exclude.mockResolvedValue({ ok: true });
    await mount();
    await open("Acme Cargas");
    await act(async () => button("Dismiss")?.click());
    expect(api.discovery.dismiss).toHaveBeenCalledWith({ id: "cand-1" });
    await open("Acme Cargas");
    await act(async () => button("Exclude")?.click());
    expect(api.discovery.exclude).toHaveBeenCalledWith({ id: "cand-1" });
  });

  it("says so when a decision fails", async () => {
    api.discovery.exclude.mockRejectedValue(new Error("Add the site or the CNPJ first"));
    await mount();
    await open("Acme Cargas");
    await act(async () => button("Exclude")?.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't do that. Try again.",
    );
  });

  it("sends only the companies that were ticked, after one agreement, and stays on the map", async () => {
    api.discovery.list.mockResolvedValue([
      candidate({ id: "c1", name: "Acme Cargas" }),
      candidate({ id: "c2", name: "Beta Obras", domain: "beta.example" }),
      candidate({ id: "c3", name: "Gama Sul", domain: "gama.example" }),
    ]);
    api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
    api.discovery.send.mockResolvedValue({ accountId: "acc-1" });
    await mount();
    await click('[aria-label="Select Acme Cargas"]');
    await click('[aria-label="Select Gama Sul"]');
    expect(panel()?.textContent).toContain("2 selected");
    await act(async () => button("Send to Accounts", panel()!)?.click());
    expect(api.discovery.send.mock.calls.map(([input]) => input.id)).toEqual(["c1", "c3"]);
    expect(onOpenAccount).not.toHaveBeenCalled();
  });

  it("selects every company shown, and dismisses them together", async () => {
    api.discovery.list.mockResolvedValue([
      candidate({ id: "c1", name: "Acme Cargas" }),
      candidate({ id: "c2", name: "Beta Obras", domain: "beta.example" }),
    ]);
    api.discovery.dismiss.mockResolvedValue({ ok: true });
    await mount();
    await click('[aria-label="Select all"]');
    expect(panel()?.textContent).toContain("2 selected");
    await act(async () => button("Dismiss", panel()!)?.click());
    expect(api.discovery.dismiss).toHaveBeenCalledTimes(2);
  });

  it("keeps the excluded aside, behind a quiet button, where each can be allowed again", async () => {
    api.discovery.exclusions.mockResolvedValue([
      {
        id: "ex-1",
        name: "Beta",
        domain: null,
        cnpjRoot: "11222333",
        createdAt: "2026-11-06T12:00:00.000Z",
      },
    ]);
    api.discovery.restoreExclusion.mockResolvedValue({ ok: true });
    await mount();
    expect(container.textContent).not.toContain("Allow again");
    await act(async () => button("Excluded · 1")?.click());
    expect(document.body.textContent).toContain("CNPJ 11.222.333 and branches");
    await act(async () => button("Allow again", document.body)?.click());
    expect(api.discovery.restoreExclusion).toHaveBeenCalledWith({ id: "ex-1" });
  });
});

describe("the map of the companies found", () => {
  const pin = (name: string) =>
    container.querySelector<HTMLElement>(`[data-pin][aria-label="${name}"]`);

  it("puts a pin on each company at its exact point, and none for a company with no place", async () => {
    api.discovery.list.mockResolvedValue([
      candidate({ id: "c1", name: "Acme Cargas" }),
      candidate({ id: "c2", name: "Sem Lugar", domain: "sem.example", location: null }),
    ]);
    await mount();
    await openMap();
    expect(pin("Acme Cargas")).not.toBeNull();
    expect(pin("Sem Lugar")).toBeNull();
    // Never left out: it stays on the list, marked as not on the map.
    expect(panel()?.textContent).toContain("Sem Lugar");
    expect(panel()?.querySelector('[aria-label="Not on the map"]')).not.toBeNull();
  });

  it("shows the company and what to do with it when the pointer is over its pin", async () => {
    await mount();
    await openMap();
    await act(async () => pin("Acme Cargas")?.dispatchEvent(new MouseEvent("mouseenter")));
    const card = container.querySelector<HTMLElement>('[role="dialog"][aria-label="Acme Cargas"]');
    expect(card?.textContent).toContain("Av. Recife, 100 · Recife - PE");
    expect(card?.textContent).toContain("4.6");
    await act(async () => button("Send to Accounts", card!)?.click());
    expect(document.body.textContent).toContain("Agree");
  });

  it("opens the company on a click", async () => {
    await mount();
    await openMap();
    await act(async () => pin("Acme Cargas")?.click());
    expect(container.querySelector("h2")?.textContent).toBe("Acme Cargas");
  });

  it("folds the companies into a corner on a wide screen, and brings them back", async () => {
    const wideScreen = vi.fn(() => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal("matchMedia", wideScreen);
    try {
      await mount();
      await openMap();
      await click('[aria-label="Minimize"]');
      expect(panel()?.className).toContain("hidden");
      await act(async () => button("1 company")?.click());
      expect(panel()?.className).not.toContain("hidden");
      // Opening a company from its pin brings the list back too.
      await click('[aria-label="Minimize"]');
      await act(async () => pin("Acme Cargas")?.click());
      expect(container.querySelector("h2")?.textContent).toBe("Acme Cargas");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("puts a company with no place on the map once its CEP is added", async () => {
    api.discovery.list.mockResolvedValue([candidate({ location: null })]);
    api.discovery.locate.mockResolvedValue({});
    await mount();
    await openMap();
    await open("Acme Cargas");
    await typeInto("CEP of Acme Cargas", "50000-000");
    await act(async () => button("Add CEP")?.click());
    expect(api.discovery.locate).toHaveBeenCalledWith({ id: "cand-1", postalCode: "50000-000" });
  });

  it("says so when the CEP is unknown", async () => {
    api.discovery.list.mockResolvedValue([candidate({ location: null })]);
    api.discovery.locate.mockRejectedValue(new Error("No address found"));
    await mount();
    await openMap();
    await open("Acme Cargas");
    await typeInto("CEP of Acme Cargas", "00000000");
    await act(async () => button("Add CEP")?.click());
    expect(container.textContent).toContain("No address found for this CEP.");
  });
});

describe("the filters", () => {
  const two = [
    candidate({ id: "c1", name: "Acme Cargas" }),
    candidate({
      id: "c2",
      name: "Beta Obras",
      domain: "beta.example",
      legalIdentifier: "11222333000181",
      location: { city: "Santos", state: "SP", country: "BR", source: "manual" },
      profile: { rating: 3.2, size: "me" },
    }),
  ];
  /** Finds a CNAE by what was typed and ticks it, as a person would. */
  const chooseCnae = async (typed: string, code: string) => {
    await typeInto("Search CNAE", typed);
    await vi.waitFor(() => expect(document.querySelector(`#cnae-${code}`)).not.toBeNull());
    await click(`#cnae-${code}`);
  };

  it("narrow the companies found to the state chosen", async () => {
    api.discovery.list.mockResolvedValue(two);
    await mount();
    await pick("State", "SP");
    expect(panel()?.textContent).toContain("Beta Obras");
    expect(panel()?.textContent).not.toContain("Acme Cargas");
  });

  it("narrow them by rating and size, and the narrowing goes with Clear", async () => {
    api.discovery.list.mockResolvedValue(two);
    await mount();
    await pick("Least rating", "4");
    expect(panel()?.textContent).not.toContain("Beta Obras");
    await act(async () => button("Clear")?.click());
    // Micro only: from the second place to the third.
    await drag("Estimated yearly revenue", "From", 1);
    await drag("Estimated yearly revenue", "Until", 2);
    expect(panel()?.textContent).toContain("Beta Obras");
    expect(panel()?.textContent).not.toContain("Acme Cargas");
  });

  const thumb = (range: string, which: "From" | "Until") =>
    document.querySelector<HTMLInputElement>(
      `[aria-label="${range}"] input[aria-label="${which}"]`,
    );
  /** Opens the Simples menu, says whether an answer can be chosen, and closes it. */
  const simplesCanBe = async (value: "yes" | "no") => {
    await act(async () => selectTrigger("Simples Nacional")?.click());
    const can = openOption(value, "Simples Nacional")?.disabled === false;
    await closeMenu();
    return can;
  };

  it("shows the revenue as a range over the sizes, the whole range being no choice at all", async () => {
    await mount();
    expect(document.body.textContent).toContain("Any revenue");
    expect(thumb("Estimated yearly revenue", "From")?.value).toBe("0");
    expect(thumb("Estimated yearly revenue", "Until")?.value).toBe("4");
    await drag("Estimated yearly revenue", "Until", 2);
    // Micro and the MEI: named under the range, so the estimate is read as the size the registry gives.
    expect(document.body.textContent).toContain("MEI · Micro (ME)");
    expect(document.body.textContent).not.toContain("Any revenue");
  });

  it("holds the revenue to the Simples: opted in leaves out the rest, not opted in leaves out the MEI", async () => {
    await mount();
    await pick("Simples Nacional", "yes");
    expect(thumb("Estimated yearly revenue", "Until")?.value).toBe("3");
    await pick("Simples Nacional", "no");
    expect(thumb("Estimated yearly revenue", "From")?.value).toBe("1");
    expect(thumb("Estimated yearly revenue", "Until")?.value).toBe("3");
  });

  it("rules out what cannot be: opted in for the rest alone, not opted in for the MEI alone", async () => {
    await mount();
    await drag("Estimated yearly revenue", "From", 3);
    expect(await simplesCanBe("yes")).toBe(false);
    expect(await simplesCanBe("no")).toBe(true);
    await drag("Estimated yearly revenue", "From", 0);
    await drag("Estimated yearly revenue", "Until", 1);
    expect(await simplesCanBe("no")).toBe(false);
    expect(await simplesCanBe("yes")).toBe(true);
  });

  it("keeps the range from reaching what the Simples choice rules out", async () => {
    await mount();
    await pick("Simples Nacional", "yes");
    // The rest cannot opt in, so the lower end never gets to it and the choice stays.
    await drag("Estimated yearly revenue", "From", 3);
    expect(Number(thumb("Estimated yearly revenue", "From")?.value)).toBeLessThan(3);
    expect(thumb("Estimated yearly revenue", "Until")?.value).toBe("3");
    expect(selectedValue("Simples Nacional")).toBe("yes");
  });

  it("asks for opening years as a range, an end left at the end of the slider asking for nothing", async () => {
    await mount();
    expect(document.body.textContent).toContain("Any year");
    await drag("Opening years", "From", 2010);
    expect(document.body.textContent).toContain(`From 2010`);
    await drag("Opening years", "From", 1970);
    expect(document.body.textContent).toContain("Any year");
  });

  it("counts the head offices and the branches among the companies found", async () => {
    api.discovery.list.mockResolvedValue([
      candidate({ id: "c1", profile: { branch: "matriz" } }),
      candidate({ id: "c2", name: "Beta", domain: "beta.example", profile: { branch: "matriz" } }),
      candidate({ id: "c3", name: "Gama", domain: "gama.example", profile: { branch: "filial" } }),
    ]);
    await mount();
    const row = (id: string) => document.querySelector(`label[for="${id}"]`)?.textContent ?? "";
    expect(row("branch-matriz")).toContain("2");
    expect(row("branch-filial")).toContain("1");
  });

  it("show only the companies the registry confirmed once a registry choice is made", async () => {
    api.discovery.list.mockResolvedValue(two);
    await mount();
    await pick("Simples Nacional", "no");
    expect(panel()?.textContent).not.toContain("Acme Cargas");
    expect(panel()?.textContent).not.toContain("Beta Obras");
  });

  it("find a CNAE by the words of its activity, with its code, and count secondary ones by default", async () => {
    await mount();
    await chooseCnae("arroz", "0111301");
    expect(container.textContent).toContain("0111-3/01 Cultivo de arroz");
    expect(
      container
        .querySelector('[aria-label="Count secondary activities too"]')
        ?.getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("allow saving a search once choices describe the companies", async () => {
    await mount();
    await openSaved();
    expect(button("Save search", document.body)).toBeUndefined();
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    await chooseCnae("edificios", "4120400");
    await openSaved();
    expect(button("Save search", document.body)).toBeDefined();
  });

  it("offer every city of Brazil with its state, and only the state's own once one is chosen", async () => {
    await mount();
    await typeInto("Search cities", "Recife");
    await vi.waitFor(() => expect(document.getElementById("city-Recife - PE")).not.toBeNull());
    await typeInto("Search cities", "");
    await pick("State", "PE");
    await vi.waitFor(() => expect(document.getElementById("city-Recife")).not.toBeNull());
    expect(document.getElementById("city-Campinas")).toBeNull();
    expect(document.querySelector('input[aria-label="Neighborhoods"]')).toBeNull();
  });

  it("save as a search with every choice, the cost in plain sight, turned on", async () => {
    api.discovery.createRound.mockResolvedValue({});
    await mount();
    await chooseCnae("edificios", "4120400");
    await click('[aria-label="Count secondary activities too"]');
    await pick("State", "SP");
    await vi.waitFor(() => expect(document.querySelector("#city-Campinas")).not.toBeNull());
    await click("#city-Campinas");
    await click("#city-Sorocaba");
    await drag("Estimated yearly revenue", "From", 1);
    await drag("Estimated yearly revenue", "Until", 3);
    await click("#branch-matriz");
    await drag("Opening years", "From", 2010);
    await pick("Simples Nacional", "yes");
    await pick("Least rating", "4");
    await click("#has-website");
    await saveSearch();
    expect(document.body.textContent).toContain(
      "Estimate: 20 credits, only for companies delivered",
    );
    await act(async () => button("Save", document.body)?.click());
    expect(api.discovery.createRound).toHaveBeenCalledWith({
      name: "Construção de edifícios · Campinas, Sorocaba",
      criteria: {
        cnaes: ["4120400"],
        cnaeScope: "primary",
        state: "SP",
        cities: ["Campinas", "Sorocaba"],
        sizes: ["me", "epp"],
        branch: "matriz",
        openedFrom: "2010-01-01",
        simples: true,
        minRating: 4,
        hasWebsite: true,
        country: "BR",
      },
      frequency: "manual",
      maxResults: 10,
      enabled: true,
    });
  });

  it("runs a search directly in Discovery without needing a bot (zero chat friction)", async () => {
    api.bots.list.mockResolvedValue([]);
    await mount();
    await chooseCnae("arroz", "0111301");
    await startSearch();
    expect(api.discovery.createRound).toHaveBeenCalledTimes(1);
    expect(api.discovery.runRound).toHaveBeenCalledWith({
      id: "round-created",
      credits: expect.any(Number),
    });
    expect(api.threads.send).not.toHaveBeenCalled();
  });

  it("can still delegate a search to a bot with hidden agentContext when requested", async () => {
    api.bots.list.mockResolvedValue([{ id: "bot-1", name: "Prospectora", color: "blue" }]);
    await mount();
    await chooseCnae("arroz", "0111301");
    await startSearchWithBot();
    expect(api.discovery.runRound).not.toHaveBeenCalled();
    expect(api.threads.send).toHaveBeenCalledWith(
      expect.objectContaining({
        botId: "bot-1",
        text: expect.stringContaining("10 companies"),
        agentContext: expect.stringContaining("DISCOVERY SEARCH REQUEST"),
      }),
    );
    // agentContext instructions must not leak into visible text
    const call = api.threads.send.mock.calls[0]?.[0];
    expect(call?.text).not.toContain("DISCOVERY SEARCH REQUEST");
    expect(call?.text).not.toContain("alreadyConfirmed");
    // The person stays on the map, with the bot at work beside it.
    expect(onOpenBot).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(dock()).not.toBeNull());
  });

  it("show the bot at work beside the map, from the search on, and answer it there", async () => {
    api.bots.list.mockResolvedValue([{ id: "bot-1", name: "Prospectora", color: "blue" }]);
    api.threads.followUp.mockResolvedValue({ ok: true });
    await mount();
    await chooseCnae("arroz", "0111301");
    await startSearchWithBot();
    await vi.waitFor(() => expect(dock()?.textContent).toContain("Found 4 so far"));
    expect(dock()?.textContent).toContain("Search: 10 companies");
    expect(dock()?.textContent).not.toContain("An older conversation");
    // The bot is still working, so the answer joins its run.
    await typeInto("Message Prospectora", "Include Niterói");
    await act(async () => dock()?.querySelector<HTMLElement>('button[aria-label="Send"]')?.click());
    expect(api.threads.followUp).toHaveBeenCalledWith(
      expect.objectContaining({ botId: "bot-1", text: "Include Niterói" }),
    );
    expect(api.threads.send).toHaveBeenCalledTimes(1);
  });

  it("fold the bot to its avatar, which glows only while it works, and open it again", async () => {
    api.bots.list.mockResolvedValue([{ id: "bot-1", name: "Prospectora", color: "blue" }]);
    await mount();
    await chooseCnae("arroz", "0111301");
    await startSearchWithBot();
    await vi.waitFor(() => expect(dock()).not.toBeNull());
    await click('[aria-label="Minimize"]');
    expect(dock()).toBeNull();
    const avatar = () => container.querySelector('button[aria-label="Open Prospectora"]');
    await vi.waitFor(() => expect(avatar()?.getAttribute("data-working")).toBe("true"));
    await click('[aria-label="Open Prospectora"]');
    expect(dock()).not.toBeNull();
    await click('[aria-label="Open chat with Prospectora"]');
    expect(onOpenBot).toHaveBeenCalledWith("bot-1");
  });

  it("save a search without a source: each run picks the registry, the map or a signal's source as it needs", async () => {
    api.discovery.createRound.mockResolvedValue({});
    await mount();
    await chooseCnae("arroz", "0111301");
    await saveSearch();
    expect(document.querySelector('[aria-label="Where to look"]')).toBeNull();
    await act(async () => button("Save", document.body)?.click());
    expect(api.discovery.createRound.mock.calls[0]?.[0].criteria).not.toHaveProperty("via");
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

describe("the saved searches", () => {
  /** Opens one saved search from the list. */
  const choose = async (name: string) => {
    await openSaved();
    await act(async () =>
      [...document.body.querySelectorAll("button")]
        .find((item) => item.firstElementChild?.textContent === name)
        ?.click(),
    );
  };

  it("list each search with what it looks for, exact count and how the last run went", async () => {
    api.discovery.rounds.mockResolvedValue([round()]);
    await mount();
    await openSaved();
    const text = document.body.textContent ?? "";
    expect(text).toContain("Logística PE");
    expect(text).toContain("transportadoras · PE · 10 companies");
    expect(text).toContain("Last run: 4 new companies");
  });

  it("names a source error as the largest loss when no companies were shown", async () => {
    api.discovery.rounds.mockResolvedValue([
      round({
        lastRunStats: {
          funnel: {
            scraped: 0,
            dateCut: 0,
            placeCut: 0,
            titleOk: 0,
            matched: 0,
            sectorOk: 0,
            shown: 0,
            left: {},
            actors: [{ name: "map", status: "error", rows: 0, seconds: 0.57 }],
          },
        },
      }),
    ]);
    await mount();
    await choose("Logística PE");
    expect(container.textContent).toContain("Biggest loss: a source error.");
  });

  it("say plainly when a search cannot run: no credits, no key, a failure", async () => {
    api.discovery.rounds.mockResolvedValue([
      round({ id: "a", name: "A", lastRunStatus: "no_credits" }),
      round({ id: "b", name: "B", lastRunStatus: "no_key" }),
      round({ id: "c", name: "C", lastRunStatus: "error" }),
    ]);
    await mount();
    await openSaved();
    const text = document.body.textContent ?? "";
    expect(text).toContain("Out of credits");
    expect(text).toContain("Search service not set up");
    expect(text).toContain("Last run failed");
  });

  it("say there is none yet", async () => {
    await mount();
    await openSaved();
    expect(document.body.textContent).toContain("No saved searches");
  });

  it("show what one looks for, and only the companies it found, until it is closed", async () => {
    api.discovery.rounds.mockResolvedValue([round()]);
    api.discovery.list.mockResolvedValue([
      candidate({ id: "c1", name: "Acme Cargas", reason: "Logística PE" }),
      candidate({ id: "c2", name: "Beta Obras", reason: "Outra busca" }),
    ]);
    await mount();
    await choose("Logística PE");
    expect(selectedValue("State")).toBe("PE");
    expect(container.querySelector('section[aria-label="Logística PE"]')).not.toBeNull();
    expect(container.textContent).not.toContain("This search isn't saved");
    expect(panel()?.textContent).toContain("Acme Cargas");
    expect(panel()?.textContent).not.toContain("Beta Obras");
    await click('[aria-label="Close search"]');
    expect(panel()?.textContent).toContain("Beta Obras");
  });

  it("shows candidates matching roundId even if reason differs from round name", async () => {
    api.discovery.rounds.mockResolvedValue([round({ id: "round-1", name: "Logística PE" })]);
    api.discovery.list.mockResolvedValue([
      candidate({ id: "c1", name: "Acme Cargas", roundId: "round-1", reason: "Direct search" }),
      candidate({ id: "c2", name: "Beta Obras", roundId: "round-other", reason: "Outra busca" }),
    ]);
    await mount();
    await choose("Logística PE");
    expect(panel()?.textContent).toContain("Acme Cargas");
    expect(panel()?.textContent).not.toContain("Beta Obras");
  });

  it("runs a selected saved search directly in Discovery without opening a bot", async () => {
    api.discovery.rounds.mockResolvedValue([round()]);
    await mount();
    await choose("Logística PE");
    await act(async () =>
      (
        button("Start search") ??
        document.body.querySelector<HTMLElement>('[data-testid="discovery-confirm-search"]')
      )?.click(),
    );
    expect(api.discovery.runRound).toHaveBeenCalledWith(expect.objectContaining({ id: "round-1" }));
    expect(api.threads.send).not.toHaveBeenCalled();
    expect(onOpenBot).not.toHaveBeenCalled();
  });

  it("do not offer to run a search that is already waiting", async () => {
    api.discovery.rounds.mockResolvedValue([round({ runRequested: true })]);
    await mount();
    await choose("Logística PE");
    expect(container.textContent).toContain("Waiting to run");
    expect(button("Searching…")?.hasAttribute("disabled")).toBe(true);
  });

  it("hides automatic frequency and daily credits for saved searches", async () => {
    api.discovery.rounds.mockResolvedValue([
      round({ id: "a", name: "A", frequency: "daily" }),
      round({ id: "b", name: "B", frequency: "twice_daily" }),
      round({ id: "c", name: "C", frequency: "manual" }),
    ]);
    await mount();
    await openSaved();
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("about 3 credits a day");
    expect(text).not.toContain("credits a day");
    expect(text).not.toContain("Once a day");
  });

  it("do not show an enabled toggle, can be run on demand, and are deleted", async () => {
    api.discovery.rounds.mockResolvedValue([round({ enabled: false })]);
    api.bots.list.mockResolvedValue([{ id: "bot-1", name: "Prospectora", color: "blue" }]);
    api.discovery.deleteRound.mockResolvedValue({ ok: true });
    await mount();
    await openSaved();
    expect(document.body.querySelector('[aria-label="Turn on Logística PE"]')).toBeNull();
    await click('[aria-label="Run Logística PE"]');
    expect(api.discovery.runRound).toHaveBeenCalledWith({
      id: "round-1",
      credits: expect.any(Number),
    });
    expect(api.threads.send).not.toHaveBeenCalled();
    expect(onOpenBot).not.toHaveBeenCalled();

    await openSaved();
    await click('[aria-label="Delete Logística PE"]');
    expect(api.discovery.deleteRound).toHaveBeenCalledWith({ id: "round-1" });
  });

  it("say where the companies were lost when a search finds nothing new", async () => {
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
      round({
        id: "d",
        name: "D",
        lastRunStatus: "ok",
        lastRunFound: 0,
        lastRunStats: { returned: 5, named: 5, inPlace: 4, added: 0, known: 3 },
      }),
    ]);
    await mount();
    await openSaved();
    const text = document.body.textContent ?? "";
    expect(text).toContain("Nothing found with these filters in the chosen place");
    expect(text).toContain("Nothing found: 8 returned, none in the chosen place");
    expect(text).toContain("Nothing new: all 6 found were already known");
    expect(text).toContain("3 already-known companies were updated in this search");
  });
});

describe("searching by signal", () => {
  it("lists only the signals that have a recipe to find companies today", async () => {
    await mount();
    await optionValues("Signal");
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((option) =>
      option.textContent?.trim(),
    );
    expect(options).toEqual([
      "Any signal",
      "Vagas: Contratação aberta por cargo",
      "Vagas: Contratação em escala (3+ vagas)",
      "Anúncios: Meta (Facebook e Instagram)",
      "Anúncios: Google",
      "Anúncios: LinkedIn",
      "Registro na Receita: Empresa nova",
      "Registro na Receita: Nova filial aberta (Receita Federal)",
      "Registro na Receita: Expansão para outro estado (nova filial)",
      "Contratos públicos",
      "Financiamento BNDES/Finep",
    ]);
  });

  it("asks no roles for a signal the registry records, and looks for it in the Federal Revenue data", async () => {
    api.discovery.registryBase.mockResolvedValue({ states: ["RS"] });
    api.discovery.createRound.mockResolvedValue({});
    await mount();
    await pick("Signal", "nova-empresa-aberta");
    expect(container.textContent).not.toContain("Roles to look for");
    await pick("State", "RS");
    await saveSearch();
    await vi.waitFor(() => expect(document.body.textContent).toContain("Federal Revenue data"));
    expect(selectTrigger("Where to look")).toBeNull();
    await act(async () => button("Save", document.body)?.click());
    expect(api.discovery.createRound).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: expect.objectContaining({ signal: "nova-empresa-aberta", state: "RS" }),
      }),
    );
  });

  it("says when the Federal Revenue data is not imported for the state of a registry signal", async () => {
    api.discovery.registryBase.mockResolvedValue({ states: ["RS"] });
    await mount();
    await pick("Signal", "nova-filial-ou-sede");
    await pick("State", "SP");
    await saveSearch();
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(
        "The Federal Revenue data is not imported for this state yet.",
      ),
    );
    expect(button("Save", document.body)?.hasAttribute("disabled")).toBe(true);
  });

  it("looks for public contracts and BNDES financing on their own public sources", async () => {
    await mount();
    await pick("Signal", "licitacoes");
    await saveSearch();
    await vi.waitFor(() => expect(document.body.textContent).toContain("Public contracts (PNCP)"));
  });

  it("asks which roles to look for once a signal is chosen, and needs at least one", async () => {
    await mount();
    expect(container.textContent).not.toContain("Roles to look for");
    await pick("Signal", "abertura-de-vagas");
    expect(container.textContent).toContain("Roles to look for");
    expect(container.textContent).toContain("Analista de comércio exterior");
    await openSaved();
    expect(button("Save search", document.body)).toBeUndefined();
  });

  it("saves a search for the signal and the chosen roles, with no segment needed", async () => {
    api.discovery.createRound.mockResolvedValue({});
    await mount();
    await pick("Signal", "abertura-de-vagas");
    await act(async () =>
      (document.getElementById("role-Analista de comércio exterior") as HTMLElement)?.click(),
    );
    await saveSearch();
    expect(document.body.textContent).toContain("Job postings");
    await act(async () => button("Save", document.body)?.click());
    expect(api.discovery.createRound).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Vagas: Contratação aberta por cargo",
        criteria: expect.objectContaining({
          signal: "abertura-de-vagas",
          jobRoles: ["Analista de comércio exterior"],
          country: "BR",
        }),
        enabled: true,
      }),
    );
  });

  it("prioritizes matching sector roles and hides mismatched sector roles when a CNAE is active", async () => {
    await mount();
    await typeInto("Search CNAE", "6911");
    await vi.waitFor(() => expect(document.querySelector("#cnae-6911701")).not.toBeNull());
    await click("#cnae-6911701");
    await pick("Signal", "abertura-de-vagas");
    expect(container.textContent).toContain("Jurídico empresarial");
    expect(container.textContent).not.toContain("Analista de comércio exterior");
    expect(container.textContent).toContain("More areas");
  });

  it("stops on an implausible role/CNAE, then searches with the flag after the person agrees", async () => {
    api.bots.list.mockResolvedValue([{ id: "bot-1", name: "Prospectora" }]);
    await mount();
    await typeInto("Search CNAE", "restaurantes");
    await vi.waitFor(() => expect(document.querySelector("#cnae-5611201")).not.toBeNull());
    await click("#cnae-5611201");
    await pick("Signal", "abertura-de-vagas");
    await act(async () => button("More areas")?.click());
    await click('[id="role-Tech Lead"]');
    const alert = () => container.querySelector('[role="alert"]');
    expect(alert()?.textContent).toContain("does not fit");
    expect(alert()?.textContent).toContain("Gerente de restaurante");

    await startSearch();
    expect(api.threads.send).not.toHaveBeenCalled();
    expect(alert()?.textContent).toContain("Gerente de restaurante");

    await act(async () => button("Search anyway", alert()!)?.click());
    expect(api.discovery.createRound).toHaveBeenCalledTimes(1);
    expect(api.discovery.runRound).toHaveBeenCalledWith({
      id: "round-created",
      credits: expect.any(Number),
    });
    expect(alert()?.textContent).toContain("Gerente de restaurante");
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
    const names = [...panel()!.querySelectorAll("tbody tr")].map((row) => row.textContent ?? "");
    expect(names[0]).toContain("Recente");
    expect(names[1]).toContain("Antiga");
    await open("Recente");
    expect(container.textContent).toContain("yesterday");
    const link = container.querySelector<HTMLAnchorElement>('a[href="https://jobs.example/new"]');
    expect(link?.textContent).toBe("Vaga nova");
    expect(link?.getAttribute("rel")).toContain("noreferrer");
  });

  it("starts on the signal it came from", async () => {
    await mount("abertura-de-vagas");
    expect(selectedValue("Signal")).toBe("abertura-de-vagas");
    expect(container.textContent).toContain("Roles to look for");
  });
});

describe("direct niche search and empty-result feedback", () => {
  it("runs a direct search from the free-text niche bar without requiring a CNAE code", async () => {
    await mount();
    await typeInto("Search niche or activity", "importadoras");
    await startSearch();
    expect(api.discovery.createRound).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "importadoras",
        criteria: expect.objectContaining({ query: "importadoras", country: "BR" }),
      }),
    );
    expect(api.discovery.runRound).toHaveBeenCalledWith({
      id: "round-created",
      credits: expect.any(Number),
    });
  });

  it("shows a clear diagnostic notice and one-click filter loosening button when an active search finds nothing", async () => {
    api.discovery.list.mockResolvedValue([]);
    api.discovery.rounds.mockResolvedValue([
      {
        id: "round-empty",
        name: "Importadoras SP",
        criteria: { country: "BR", query: "importadoras", state: "SP", hasWebsite: true },
        frequency: "manual",
        maxResults: 10,
        enabled: true,
        nextRunAt: null,
        lastRunAt: "2026-11-25T10:00:00.000Z",
        lastRunStatus: "empty",
        lastRunFound: 0,
        lastRunStats: {
          returned: 12,
          named: 12,
          inPlace: 0,
          added: 0,
          left: { no_site: 9 },
        },
        runRequested: false,
      },
    ]);
    await mount();
    await openSaved();
    await act(async () => {
      [...document.body.querySelectorAll("button")]
        .find((item) => item.textContent?.includes("Importadoras SP"))
        ?.click();
    });
    const notice = container.querySelector('[data-testid="discovery-empty-notice"]');
    expect(notice?.textContent).toContain("Nothing found");
    const loosenButton = button("Include companies without a website", notice!);
    expect(loosenButton).toBeDefined();
    await act(async () => loosenButton?.click());
    expect(api.discovery.createRound).toHaveBeenCalledWith(
      expect.objectContaining({
        criteria: expect.not.objectContaining({ hasWebsite: true }),
      }),
    );
    expect(api.discovery.runRound).toHaveBeenCalled();
  });

  it("keeps candidates delivered by the active round visible even when an open-source fallback omitted the paid signal", async () => {
    api.discovery.list.mockResolvedValue([
      candidate({
        id: "fallback-1",
        name: "Fallback Logística",
        roundId: "round-ads",
        reason: "Anúncios SP",
        evidence: undefined,
        location: { city: "São Paulo", state: "SP", country: "BR", source: "registry" },
        legalIdentifier: "11222333000181",
        profile: {
          cnae: { code: "4930202", description: "Transporte rodoviário de carga" },
        },
      }),
    ]);
    api.discovery.rounds.mockResolvedValue([
      {
        id: "round-ads",
        name: "Anúncios SP",
        criteria: { country: "BR", signal: "anuncios-meta", cnaes: ["4930202"], state: "SP" },
        frequency: "manual",
        maxResults: 10,
        enabled: true,
        nextRunAt: null,
        lastRunAt: "2026-11-25T10:00:00.000Z",
        lastRunStatus: "ok",
        lastRunFound: 1,
        lastRunStats: { returned: 1, named: 1, inPlace: 1, added: 1 },
        runRequested: false,
      },
    ]);
    await mount();
    await openSaved();
    await act(async () => {
      [...document.body.querySelectorAll("button")]
        .find((item) => item.textContent?.includes("Anúncios SP"))
        ?.click();
    });
    expect(panel()?.textContent).toContain("Fallback Logística");
  });
});
