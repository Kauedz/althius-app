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

const csv = vi.hoisted(() => ({ downloadCsv: vi.fn() }));
vi.mock("../../lib/accounts/csv", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/accounts/csv")>()),
  downloadCsv: csv.downloadCsv,
}));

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

async function mount() {
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <DescobertaPage onOpenAccount={onOpenAccount} />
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
  csv.downloadCsv.mockReset();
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
  it("renders top tabs with formatted total counter ('27,3M'), disabled Pessoas ('em breve'), and lazy-mounts the map with shared filters on Mapa", async () => {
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
    expect(mapaTab?.textContent).toContain("Mapa");
    expect(empresasTab?.textContent).toContain("Lista de Empresas");
    expect(empresasTab?.textContent).toContain("27,3M");
    expect(pessoasTab?.textContent).toContain("Lista de Pessoas");
    expect(pessoasTab?.textContent).toContain("em breve");
    expect(pessoasTab?.disabled || pessoasTab?.getAttribute("aria-disabled") === "true").toBe(true);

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
    expect(panel.textContent).toContain("Filtros (3)");

    // Toggle "Filtros básicos" off
    const basicSwitch = container.querySelector<HTMLElement>('[aria-label="Filtros básicos"]')!;
    await act(async () => basicSwitch.click());
    await settle();

    expect(panel.textContent).toContain("Filtros (0)");
    expect(api.descoberta.search).toHaveBeenLastCalledWith({
      filters: {},
      limit: 50,
    });

    // Search filter groups
    const searchInput = container.querySelector<HTMLInputElement>('[aria-label="Buscar filtro"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(searchInput, "pgfn");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector('[data-filter-group="dividas"]')).not.toBeNull();
    expect(container.querySelector('[data-filter-group="cnae-primario"]')).toBeNull();

    // Collapse and reopen filter panel
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Recolher filtros"]')?.click(),
    );
    expect(container.querySelector('[data-testid="descoberta-filters-panel"]')).toBeNull();

    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Mostrar filtros"]')?.click(),
    );
    expect(container.querySelector('[data-testid="descoberta-filters-panel"]')).not.toBeNull();
  });

  it("renders company table rows with formatted CNPJ, 'Enriqueça para ver', lit/dimmed scribble links, CNAE activities, and PGFN/Simples tags", async () => {
    await mount();

    const rows = container.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(2);

    // Row 1: Acme Cloud (website + linkedin lit, instagram/facebook/x dimmed, missing phone/email -> Enriqueça para ver)
    const firstRow = rows[0]!;
    expect(firstRow.textContent).toContain("Acme Cloud");
    expect(firstRow.textContent).toContain("ACME TECNOLOGIA E SISTEMAS S.A.");
    expect(firstRow.textContent).toContain("12.345.678/0001-95");
    expect(firstRow.textContent).toContain("Enriqueça para ver");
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

  it("handles bulk selection, CSV export, LGPD-gated enrichment, and cursor pagination with 'Itens por página'", async () => {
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

    // Select first row and export CSV
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Selecionar Acme Cloud"]')?.click(),
    );
    expect(container.textContent).toContain("1 selecionadas");

    const bulkBar = container.querySelector('[data-testid="descoberta-bulk-bar"]')!;
    const exportBtn = [...bulkBar.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Exportar"),
    );
    await act(async () => exportBtn?.click());
    expect(csv.downloadCsv).toHaveBeenCalledOnce();
    expect((csv.downloadCsv.mock.calls[0] as [string, string])[1]).toContain("Acme Cloud");

    // Click bulk Enriquecer -> opens LGPD dialog -> Agree -> creates account & dispatches enrichment
    const enrichBtn = [...bulkBar.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Enriquecer"),
    );
    await act(async () => enrichBtn?.click());
    await settle();

    const dialogAgree = [...document.body.querySelectorAll("button")].find(
      (b) => b.textContent === "Agree" || b.textContent?.includes("Concordar"),
    );
    expect(dialogAgree).toBeDefined();
    await act(async () => dialogAgree?.click());
    await settle();

    expect(api.lgpd.accept).toHaveBeenCalledOnce();
    expect(api.discovery.add).toHaveBeenCalledOnce();
    expect(api.discovery.send).toHaveBeenCalledWith({ id: "cand-acme" });
    expect(onOpenAccount).toHaveBeenCalledWith("acc-acme");

    // Cursor pagination: click Próxima
    const nextBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Próxima"),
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
});
