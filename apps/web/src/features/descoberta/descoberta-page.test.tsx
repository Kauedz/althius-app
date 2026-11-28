// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  descoberta: {
    catalog: vi.fn(),
    options: vi.fn(),
    search: vi.fn(),
    mapAggregates: vi.fn(),
    enqueueEnrichment: vi.fn(),
    addToList: vi.fn(),
    people: vi.fn(),
    scanSignals: vi.fn(),
    listTags: vi.fn(),
    addTag: vi.fn(),
    removeTag: vi.fn(),
    listTagged: vi.fn(),
  },
  discovery: {
    list: vi.fn(),
    exclusions: vi.fn(),
    rounds: vi.fn(),
    createRound: vi.fn(),
    runRound: vi.fn(),
    updateRound: vi.fn(),
    deleteRound: vi.fn(),
    add: vi.fn(),
    addByCnpj: vi.fn(),
    send: vi.fn(),
    dismiss: vi.fn(),
    exclude: vi.fn(),
    restoreExclusion: vi.fn(),
    locate: vi.fn(),
  },
  lgpd: { status: vi.fn(), accept: vi.fn() },
  accounts: { list: vi.fn(), subscribe: vi.fn() },
  contacts: { list: vi.fn() },
  bots: { list: vi.fn() },
  threads: { send: vi.fn() },
}));

vi.mock("./mapa/DescobertaMapaTab", () => ({
  DescobertaMapaTab: (props: { filters?: unknown }) => (
    <div data-testid="descoberta-mapa" data-filters={JSON.stringify(props.filters ?? null)} />
  ),
}));

vi.mock("../../lib/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => "space-1",
}));

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    useLingui: () => ({ t, i18n: { locale: "pt-BR" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});

import { descobertaCatalog } from "@althius/contracts";
import { DescobertaPage } from "./descoberta-page";

function companyDto(overrides: Record<string, unknown> = {}) {
  return {
    cnpj: "12345678000195",
    root: "12345678",
    legalName: "ACME TECNOLOGIA E SISTEMAS S.A.",
    tradeName: "Acme Cloud",
    headOffice: true,
    cnae: "6201501",
    cnaeText: "Desenvolvimento de programas de computador sob encomenda",
    state: "SP",
    city: "São Paulo",
    cityCode: "7107",
    district: "Itaim Bibi",
    postalCode: "04538132",
    street: "Av. Brigadeiro Faria Lima",
    number: "3477",
    openedAt: "2021-05-10",
    capital: 500_000,
    size: "03",
    simples: true,
    mei: false,
    phone: null,
    emailDomain: null,
    latitude: -23.58,
    longitude: -46.68,
    geoPrecision: "cep" as const,
    employeeBand: { min: 10, max: 49, label: "10-49", source: "estimate-porte" as const },
    simplesAnnex: 5,
    website: "https://acmecloud.com.br",
    instagram: null,
    linkedin: "https://www.linkedin.com/company/acmecloud",
    facebook: null,
    ...overrides,
  };
}

let container: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;
const onOpenAccount = vi.fn();

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

async function settleDebounce() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 520));
  });
}

async function mount(props: { initialSignal?: string } = {}) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <DescobertaPage onOpenAccount={onOpenAccount} {...props} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await settle();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  for (const group of Object.values(api)) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  onOpenAccount.mockReset();

  api.descoberta.catalog.mockResolvedValue(
    descobertaCatalog([
      {
        dataset: "receita-cnpj",
        period: "2026-11",
        rows: 27_300_000,
        finishedAt: "2026-11-18T14:27:00.000Z",
        notes: "Brazil",
      },
    ]),
  );
  api.descoberta.options.mockResolvedValue({
    field: "partnerQualifications",
    options: [{ value: "49", label: "49 — Sócio-Administrador" }],
  });
  api.descoberta.search.mockResolvedValue({
    items: [
      companyDto(),
      companyDto({
        cnpj: "98765432000188",
        root: "98765432",
        legalName: "BETA LOGISTICA LTDA",
        tradeName: "Beta Cargas",
        cnae: "4930202",
        cnaeText: "Transporte rodoviário de carga",
        phone: "1133445566",
        emailDomain: "betacargas.com.br",
        website: null,
        linkedin: null,
        instagram: "https://www.instagram.com/betacargas",
        debtTotal: 120_000,
      }),
    ],
    nextCursor: "cursor-page-2",
    total: 27_300_000,
    totalIsExact: true,
  });
  api.descoberta.mapAggregates.mockResolvedValue({
    level: "uf",
    geoPrecision: "municipality",
    buckets: [
      { state: "SP", count: 8_200_000 },
      { state: "MG", count: 3_100_000 },
    ],
  });
  api.descoberta.listTags.mockResolvedValue({ tagsByCnpj: {}, availableTags: [] });
  api.descoberta.addTag.mockResolvedValue({ added: 1 });
  api.descoberta.removeTag.mockResolvedValue({ removed: 1 });
  api.descoberta.listTagged.mockResolvedValue({ tags: [], companies: [] });

  api.discovery.list.mockResolvedValue([]);
  api.discovery.exclusions.mockResolvedValue([]);
  api.discovery.rounds.mockResolvedValue([]);
  api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: false });
  api.lgpd.accept.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
  api.accounts.list.mockResolvedValue([]);
  api.accounts.subscribe.mockResolvedValue({
    [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }),
  });
  api.contacts.list.mockResolvedValue([]);
  api.bots.list.mockResolvedValue([{ id: "bot-1", name: "Orbe", color: "#F7054F" }]);
  api.threads.send.mockResolvedValue({ taskId: "t-1", runId: "r-1", seq: 1 });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("DescobertaPage (Driva layout · Parte 1)", () => {
  it("renders top tabs with formatted total counter ('27,3M'), the Pessoas tab, and lazy-mounts the map with shared filters on Mapa", async () => {
    await mount();

    const dashboardTab = container.querySelector<HTMLElement>(
      '[data-testid="descoberta-tab-dashboard"]',
    );
    const mapaTab = container.querySelector<HTMLElement>('[data-testid="descoberta-tab-mapa"]');
    const empresasTab = container.querySelector<HTMLElement>(
      '[data-testid="descoberta-tab-empresas"]',
    );
    const pessoasTab = container.querySelector<HTMLButtonElement>(
      '[data-testid="descoberta-tab-pessoas"]',
    );

    expect(dashboardTab?.textContent).toContain("Dashboard");
    expect(mapaTab?.textContent).toContain("Map");
    expect(empresasTab?.textContent).toContain("Company list");
    expect(empresasTab?.textContent).toContain("27,3M");
    expect(pessoasTab?.textContent).toContain("People list");
    expect(pessoasTab?.textContent).not.toContain("coming soon");
    expect(pessoasTab?.disabled).toBe(false);

    // Switch to Mapa tab -> lazy-mounts the map with the shared filters
    await act(async () => mapaTab?.click());
    await settle();
    await settle();
    const mapa = container.querySelector('[data-testid="descoberta-mapa"]');
    expect(mapa).not.toBeNull();
    expect(mapa?.getAttribute("data-filters")).not.toBe("null");

    // Switch to Dashboard tab -> renders KPI tiles & UF aggregates
    await act(async () => dashboardTab?.click());
    await settle();
    const dash = container.querySelector('[data-testid="descoberta-dashboard"]');
    expect(dash?.textContent).toContain("27,3M");
    expect(dash?.textContent).toContain("SP");
  });

  it("applies Filtros básicos (Ativa, Privada, Matriz) by default, toggles them off, filters accordion groups by search, and collapses the panel", async () => {
    await mount();

    expect(api.descoberta.search).toHaveBeenCalledWith({
      filters: {
        situations: ["02"],
        legalNatureKind: "privada",
        branch: "matriz",
      },
      limit: 50,
    });

    const panel = container.querySelector('[data-testid="descoberta-filters-panel"]')!;
    expect(panel.textContent).toContain("Filters (3)");

    // Toggle "Basic filters" off
    const basicSwitch = container.querySelector<HTMLElement>('[aria-label="Basic filters"]')!;
    await act(async () => basicSwitch.click());
    await settle();
    // Filters apply on their own after a short pause, with no button.
    await settleDebounce();

    expect(panel.textContent).toContain("Filters (0)");
    expect(api.descoberta.search).toHaveBeenLastCalledWith({
      filters: {},
      limit: 50,
    });

    // Search filter groups
    const searchInput = container.querySelector<HTMLInputElement>('[aria-label="Search filters"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(searchInput, "pgfn");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector('[data-filter-group="dividas"]')).not.toBeNull();
    expect(container.querySelector('[data-filter-group="cnae-primario"]')).toBeNull();

    // Collapse and reopen filter panel
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Collapse filters"]')?.click(),
    );
    expect(container.querySelector('[data-testid="descoberta-filters-panel"]')).toBeNull();

    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Show filters"]')?.click(),
    );
    expect(container.querySelector('[data-testid="descoberta-filters-panel"]')).not.toBeNull();
  });

  it("renders company table rows with formatted CNPJ, masked Receita contacts and no Enrich action, lit/dimmed scribble links, CNAE activities, and PGFN/Simples tags", async () => {
    await mount();

    const rows = container.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(2);

    // Row 1: Acme Cloud (website + linkedin lit, instagram/facebook/x dimmed, missing phone/email -> Enriqueça para ver)
    const firstRow = rows[0]!;
    expect(firstRow.textContent).toContain("Acme Cloud");
    expect(firstRow.textContent).toContain("ACME TECNOLOGIA E SISTEMAS S.A.");
    expect(firstRow.textContent).toContain("12.345.678/0001-95");
    expect(firstRow.textContent).not.toContain("Enrich");
    expect(container.querySelector('[data-testid="descoberta-enrich"]')).toBeNull();
    expect(firstRow.textContent).toContain("6201-5/01");
    expect(firstRow.textContent).toContain("Simples");

    expect(firstRow.querySelector('[data-social="website"]')?.getAttribute("data-active")).toBe(
      "true",
    );
    expect(firstRow.querySelector('[data-social="linkedin"]')?.getAttribute("data-active")).toBe(
      "true",
    );
    expect(firstRow.querySelector('[data-social="instagram"]')?.getAttribute("data-active")).toBe(
      "false",
    );
    expect(firstRow.querySelector('[data-social="x"]')?.getAttribute("data-active")).toBe("false");

    // Row 2: Beta Cargas (has phone, emailDomain, instagram, and PGFN badge)
    const secondRow = rows[1]!;
    expect(secondRow.textContent).toContain("(11) 3344-5566");
    expect(secondRow.textContent).toContain("@betacargas.com.br");
    expect(secondRow.textContent).toContain("PGFN");
    expect(secondRow.querySelector('[data-social="instagram"]')?.getAttribute("data-active")).toBe(
      "true",
    );
    expect(secondRow.querySelector('[data-social="website"]')?.getAttribute("data-active")).toBe(
      "false",
    );
  });

  it("handles bulk selection, offers no export, and paginates by cursor with 'Itens por página'", async () => {
    api.discovery.add.mockResolvedValue({
      result: "added",
      candidate: {
        id: "cand-acme",
        name: "Acme Cloud",
        domain: "acmecloud.com.br",
        legalIdentifier: "12345678000195",
        segment: null,
        location: null,
        reason: null,
        source: "manual",
        status: "new",
        accountId: null,
        createdByBotId: null,
        createdByUserId: "u-1",
        createdAt: "2026-11-26T00:00:00.000Z",
      },
    });
    api.discovery.send.mockResolvedValue({ accountId: "acc-acme" });

    await mount();

    // Select the first row
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Select Acme Cloud"]')?.click(),
    );
    expect(container.textContent).toContain("1 selected");

    const bulkBar = container.querySelector('[data-testid="descoberta-bulk-bar"]')!;
    // Companies leave Descobrir only by being added to My Accounts, which counts against the quota.
    expect(
      [...bulkBar.querySelectorAll("button")].some((b) => b.textContent?.includes("Export")),
    ).toBe(false);

    // Enrichment lives only in Minhas Contas: Descoberta offers no Enrich action.
    expect(
      [...bulkBar.querySelectorAll("button")].some((b) => b.textContent?.includes("Enrich")),
    ).toBe(false);
    expect(api.descoberta.enqueueEnrichment).not.toHaveBeenCalled();

    // Cursor pagination: click Próxima
    const nextBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Next"),
    );
    await act(async () => nextBtn?.click());
    await settle();
    expect(api.descoberta.search).toHaveBeenLastCalledWith({
      filters: {
        situations: ["02"],
        legalNatureKind: "privada",
        branch: "matriz",
      },
      limit: 50,
      cursor: "cursor-page-2",
    });
  });
  it("adds to My Accounts as the one action, keeping companies already there visible, badged and out of the selection", async () => {
    api.descoberta.search.mockResolvedValue({
      items: [
        companyDto(),
        companyDto({
          cnpj: "98765432000188",
          root: "98765432",
          legalName: "BETA LOGISTICA LTDA",
          tradeName: "Beta Cargas",
          inAccounts: true,
        }),
      ],
      nextCursor: null,
      total: 2,
      totalIsExact: true,
    });
    api.descoberta.addToList.mockResolvedValue({
      requested: 1,
      added: 1,
      alreadyInAccounts: 0,
      skipped: 0,
      overQuota: 0,
      remainingQuota: 999,
      monthlyQuota: 1000,
      resetsAt: "2026-12-01T03:00:00.000Z",
    });

    await mount();

    expect(container.querySelectorAll('[data-testid="descoberta-in-accounts"]')).toHaveLength(1);
    expect(container.textContent).toContain("Already in your accounts");
    expect(
      container
        .querySelector<HTMLButtonElement>('[aria-label="Select Beta Cargas"]')
        ?.hasAttribute("data-disabled") ||
        container.querySelector<HTMLButtonElement>('[aria-label="Select Beta Cargas"]')?.disabled,
    ).toBe(true);
    // Only the company not yet in Minhas Contas offers the row action.
    expect(container.querySelectorAll('[data-testid="descoberta-row-add-accounts"]')).toHaveLength(
      1,
    );
    expect(container.textContent).not.toContain("Descoberta list");

    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Select all on the page"]')?.click(),
    );
    expect(container.textContent).toContain("1 selected");

    await act(async () =>
      container.querySelector<HTMLElement>('[data-testid="descoberta-add-accounts"]')?.click(),
    );
    await settle();
    const agree = [...document.body.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Agree"),
    );
    expect(agree).toBeTruthy();
    await act(async () => agree?.click());
    await settle();

    expect(api.descoberta.addToList).toHaveBeenCalledWith({
      source: { kind: "cnpjs", cnpjs: ["12345678000195"] },
      max: 1,
    });
  });

  it("uses the dedicated descoberta.scanSignals endpoint up to 200 companies, combining 04:00 index hits and live round hits", async () => {
    api.descoberta.scanSignals.mockResolvedValue({
      roundId: "round-200",
      cnpjs: ["12345678000195", "98765432000188"],
      indexHits: [
        {
          cnpj: "98765432000188",
          signal: "abertura-de-vagas",
          source: "index",
          phrase: "Confirmado no índice",
        },
      ],
      pendingLiveCount: 1,
      estimatedCredits: 1,
    });
    await mount({ initialSignal: "abertura-de-vagas" });

    const searchInput = container.querySelector<HTMLInputElement>('[aria-label="Search filters"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(searchInput, "sinais");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const run = container.querySelector<HTMLButtonElement>(
      '[data-testid="descoberta-signal-scan-run"]',
    )!;
    expect(run.textContent).toContain("Find signals in 200 companies");

    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    api.descoberta.scanSignals
      .mockRejectedValueOnce(
        Object.assign(new Error("Limite excedido"), { data: { code: "member_credit_limit" } }),
      )
      .mockResolvedValueOnce({
        roundId: "round-200",
        cnpjs: ["12345678000195", "98765432000188"],
        indexHits: [
          {
            cnpj: "98765432000188",
            signal: "abertura-de-vagas",
            source: "index",
            phrase: "Confirmado no índice",
          },
        ],
        pendingLiveCount: 1,
        estimatedCredits: 1,
      });

    api.discovery.rounds.mockResolvedValue([
      { id: "round-200", runRequested: true, lastRunStatus: null },
    ]);
    api.discovery.list.mockResolvedValue([
      { id: "cand-1", legalIdentifier: "12345678000195", roundId: "round-200", status: "new" },
    ]);
    const roundsBefore = api.discovery.rounds.mock.calls.length;
    await act(async () => run.click());
    await settle();
    await settle();
    confirmSpy.mockRestore();

    expect(api.descoberta.scanSignals).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        signals: ["abertura-de-vagas"],
        limit: 200,
      }),
    );
    expect(api.descoberta.scanSignals).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        signals: ["abertura-de-vagas"],
        limit: 200,
        confirmOverLimit: true,
      }),
    );
    expect(api.discovery.rounds.mock.calls.length).toBeGreaterThan(roundsBefore);
    expect(api.discovery.createRound).not.toHaveBeenCalled();
    expect(api.discovery.runRound).not.toHaveBeenCalled();
    expect(api.threads.send).not.toHaveBeenCalled();
    const progress = container.querySelector('[data-testid="descoberta-signal-progress"]');
    expect(progress?.textContent).toContain("Finding signals in 2 companies");
    // Both the immediate index hit and the live candidate hit are marked on rows.
    expect(container.querySelectorAll('[data-testid="descoberta-signal-hit"]').length).toBe(2);
  });

  it("loads company tags from the server, removes them via RPC, and migrates legacy localStorage tags once", async () => {
    window.localStorage.setItem(
      "althius.descoberta.tags.space-1",
      JSON.stringify({
        "98765432000188": ["Legada"],
        "invalid-key": ["Ignorar"],
      }),
    );
    api.descoberta.listTags.mockResolvedValue({
      tagsByCnpj: { "12345678000195": ["Prioridade"] },
      availableTags: ["Prioridade"],
    });
    await mount();
    await settle();

    expect(api.descoberta.listTags).toHaveBeenCalledWith({
      cnpjs: ["12345678000195", "98765432000188"],
    });
    expect(api.descoberta.addTag).toHaveBeenCalledTimes(1);
    expect(api.descoberta.addTag).toHaveBeenCalledWith({
      cnpjs: ["98765432000188"],
      tag: "Legada",
    });
    expect(container.textContent).toContain("Prioridade");

    const removeBtn = container.querySelector<HTMLButtonElement>(
      '[aria-label="Remove tag Prioridade"]',
    );
    expect(removeBtn).not.toBeNull();
    await act(async () => removeBtn?.click());
    await settle();

    expect(api.descoberta.removeTag).toHaveBeenCalledWith({
      cnpj: "12345678000195",
      tag: "Prioridade",
    });
  });

  it("keeps Receita facts out of the Tags column and toggles a workspace tag from the row's own menu", async () => {
    api.descoberta.listTags.mockResolvedValue({
      tagsByCnpj: { "12345678000195": ["Prioridade"] },
      availableTags: ["Prioridade", "Parceiro"],
    });
    await mount();
    await settle();

    const rows = container.querySelectorAll("tbody tr");
    const betaCells = rows[1]!.querySelectorAll("td");
    // PGFN and the regime describe the company: they sit with its activity, never among the tags.
    expect(betaCells[4]?.textContent).toContain("PGFN");
    expect(betaCells[5]?.textContent).not.toContain("PGFN");
    expect(betaCells[5]?.textContent).not.toContain("Simples");

    const firstCells = rows[0]!.querySelectorAll("td");
    expect(firstCells[5]?.textContent).toContain("Prioridade");
    const open = firstCells[5]?.querySelector<HTMLButtonElement>('button[aria-label="Tags"]');
    expect(open).not.toBeNull();
    await act(async () => open?.click());
    await settle();

    const pressed = [...document.body.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")];
    const prioridade = pressed.find((button) => button.textContent?.includes("Prioridade"));
    const parceiro = pressed.find((button) => button.textContent?.includes("Parceiro"));
    expect(prioridade?.getAttribute("aria-pressed")).toBe("true");
    expect(parceiro?.getAttribute("aria-pressed")).toBe("false");

    await act(async () => parceiro?.click());
    await settle();
    expect(api.descoberta.addTag).toHaveBeenCalledWith({
      cnpjs: ["12345678000195"],
      tag: "Parceiro",
    });
    await act(async () => prioridade?.click());
    await settle();
    expect(api.descoberta.removeTag).toHaveBeenCalledWith({
      cnpj: "12345678000195",
      tag: "Prioridade",
    });
  });

  it("opens the workspace's tags like the exclusion list, shows who has each one and removes a tag from there", async () => {
    api.descoberta.listTags.mockResolvedValue({
      tagsByCnpj: {},
      availableTags: ["Prioridade", "Parceiro"],
    });
    api.descoberta.listTagged.mockResolvedValue({
      tags: [
        { tag: "Parceiro", count: 1 },
        { tag: "Prioridade", count: 2 },
      ],
      companies: [{ cnpj: "12345678000195", name: "Acme Cloud", city: "SAO PAULO", state: "SP" }],
    });
    await mount();
    await settle();

    const trigger = [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("Tags · 2"),
    );
    expect(trigger).not.toBeUndefined();
    await act(async () => trigger?.click());
    await settle();

    const list = document.body.querySelectorAll('[data-testid="descoberta-tagged-company"]');
    expect(list).toHaveLength(1);
    expect(list[0]?.textContent).toContain("Acme Cloud");
    expect(list[0]?.textContent).toContain("12.345.678/0001-95");
    expect(document.body.textContent).toContain("Prioridade · 2");

    await act(async () =>
      [...document.body.querySelectorAll<HTMLButtonElement>("button")]
        .find((b) => b.textContent?.includes("Prioridade · 2"))
        ?.click(),
    );
    await settle();
    expect(api.descoberta.listTagged).toHaveBeenLastCalledWith({ tag: "Prioridade" });

    await act(async () =>
      document.body
        .querySelector<HTMLButtonElement>('[data-testid="descoberta-tagged-company"] button')
        ?.click(),
    );
    await settle();
    expect(api.descoberta.removeTag).toHaveBeenCalledWith({
      cnpj: "12345678000195",
      tag: "Prioridade",
    });
  });

  it("shows the Receita phone and e-mail masked until the company is in My Accounts", async () => {
    api.descoberta.search.mockResolvedValue({
      items: [
        companyDto({
          phone: "(11) 3456-••••",
          emailDomain: null,
          emailPreview: "••••@acmecloud.com.br",
          contactMasked: true,
        }),
      ],
      nextCursor: null,
      total: 1,
      totalIsExact: true,
    });
    await mount();
    const row = container.querySelector("tbody tr")!;
    expect(row.querySelector('[data-testid="descoberta-phone"]')?.textContent).toBe(
      "(11) 3456-••••",
    );
    expect(row.querySelector('[data-testid="descoberta-email"]')?.textContent).toBe(
      "••••@acmecloud.com.br",
    );
    expect(row.textContent).not.toContain("3456-7890");
  });

  it("lists Receita partners with their company and adds the company with its partners to My Accounts", async () => {
    api.descoberta.people.mockResolvedValue({
      items: [
        {
          id: "p-1",
          name: "MARIA DA SILVA",
          kind: "2",
          qualification: "49",
          qualificationText: "Sócio-Administrador",
          ageBand: "5",
          enteredAt: "2019-03-04",
          document: "***123456**",
          company: {
            cnpj: "12345678000195",
            root: "12345678",
            name: "Acme Cloud",
            city: "São Paulo",
            state: "SP",
            inAccounts: false,
          },
        },
        {
          id: "p-2",
          name: "JOAO SOUZA",
          kind: "2",
          qualification: "22",
          qualificationText: "Sócio",
          ageBand: null,
          enteredAt: null,
          document: null,
          company: {
            cnpj: "98765432000188",
            root: "98765432",
            name: "Beta Cargas",
            city: "Campinas",
            state: "SP",
            inAccounts: true,
          },
        },
      ],
      companies: 2,
      nextCursor: null,
    });
    api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
    api.descoberta.addToList.mockResolvedValue({
      requested: 1,
      added: 1,
      alreadyInAccounts: 0,
      skipped: 0,
      overQuota: 0,
      remainingQuota: 999,
      monthlyQuota: 1000,
      resetsAt: "2026-12-01T03:00:00.000Z",
    });
    await mount();
    await act(async () =>
      container.querySelector<HTMLElement>('[data-testid="descoberta-tab-pessoas"]')?.click(),
    );
    await settle();

    expect(api.descoberta.people).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: expect.objectContaining({ branch: "matriz" }),
        limit: 25,
      }),
    );
    const rows = container.querySelectorAll('[data-testid="descoberta-person-row"]');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("MARIA DA SILVA");
    expect(rows[0]?.textContent).toContain("Sócio-Administrador");
    expect(rows[0]?.textContent).toContain("41-50 years");
    expect(rows[0]?.textContent).toContain("04/03/2019");
    expect(rows[0]?.textContent).toContain("***123456**");
    expect(rows[0]?.textContent).toContain("12.345.678/0001-95");
    expect(rows[1]?.querySelector('[data-testid="descoberta-person-in-accounts"]')).not.toBeNull();
    expect(rows[1]?.querySelector('[data-testid="descoberta-person-add"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="descoberta-people-section"]')?.textContent,
    ).not.toMatch(/@|\(\d{2}\)/);

    // Name search: words in any order, applied once typing pauses.
    const nameInput = container.querySelector<HTMLInputElement>(
      '[data-testid="descoberta-people-name"]',
    )!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setValue?.call(nameInput, "maria silva");
      nameInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
    await settle();
    expect(api.descoberta.people).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: "maria silva", limit: 25 }),
    );

    await act(async () =>
      rows[0]?.querySelector<HTMLElement>('[data-testid="descoberta-person-add"]')?.click(),
    );
    await settle();
    expect(api.descoberta.addToList).toHaveBeenCalledWith({
      source: { kind: "cnpjs", cnpjs: ["12345678000195"] },
      max: 1,
    });
  });
});
