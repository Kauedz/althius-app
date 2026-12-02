// @vitest-environment jsdom

import {
  descobertaCatalog,
  emptyIcpGrifo,
  ICP_GRIFO_PATH,
  writeIcpGrifo,
} from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  memory: {
    list: vi.fn(),
    save: vi.fn(),
    update: vi.fn(),
  },
  descoberta: {
    catalog: vi.fn(),
    options: vi.fn(),
    search: vi.fn(),
    mapAggregates: vi.fn(),
    enqueueEnrichment: vi.fn(),
    addToList: vi.fn(),
    people: vi.fn(),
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
  DescobertaMapaTab: () => <div data-testid="descoberta-mapa" />,
}));

vi.mock("../../lib/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => "space-1",
}));

vi.mock("../../lib/space-rpc", () => ({
  useSpaceRpc: () => api,
  useBoundSpaceId: () => "space-1",
}));

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    useLingui: () => ({ t, i18n: { locale: "pt-BR" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});

import { DescobertaPage } from "./descoberta-page";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();

  api.descoberta.catalog.mockResolvedValue(descobertaCatalog());
  api.descoberta.search.mockResolvedValue({
    items: [],
    total: 0,
    totalIsExact: true,
    totalIsLowerBound: false,
    nextCursor: null,
  });
  api.descoberta.listTags.mockResolvedValue({ tagsByCnpj: {}, availableTags: [] });
  api.discovery.list.mockResolvedValue([]);
  api.discovery.exclusions.mockResolvedValue([]);
  api.discovery.rounds.mockResolvedValue([]);
  api.lgpd.status.mockResolvedValue({ accepted: true, acceptedAt: "2026-01-01T00:00:00Z" });
  api.accounts.list.mockResolvedValue([]);
  api.accounts.subscribe.mockResolvedValue((async function* () {})());
  api.bots.list.mockResolvedValue([]);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("DescobertaPage ICP auto-apply and save-to-ICP", () => {
  it("auto-applies the saved ICP on mount, shows the ICP chip, and lets the user clear and re-apply it", async () => {
    const icp = emptyIcpGrifo();
    icp.organizacaoAlvo.segmentoIndustria = "Logística e transporte";
    icp.organizacaoAlvo.regiaoAtuacao = "SP, MG";
    api.memory.list.mockResolvedValue([
      { id: "doc-icp", path: ICP_GRIFO_PATH, content: writeIcpGrifo(icp), revision: 1 },
    ]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/app/contas?tab=discovery"]}>
          <QueryClientProvider client={qc}>
            <DescobertaPage onOpenAccount={vi.fn()} />
          </QueryClientProvider>
        </MemoryRouter>,
      );
    });

    await vi.waitFor(() => {
      expect(container.querySelector('[data-testid="descoberta-icp-chip"]')).not.toBeNull();
    });
    expect(container.querySelector('[data-testid="descoberta-icp-chip"]')?.textContent).toContain(
      "My ICP applied",
    );

    // Clearing the ICP chip removes it and reveals the "Apply my ICP" trigger.
    const clearBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="descoberta-icp-clear"]',
    );
    await act(async () => {
      clearBtn?.click();
    });

    expect(container.querySelector('[data-testid="descoberta-icp-chip"]')).toBeNull();
    expect(container.querySelector('[data-testid="descoberta-apply-icp"]')).not.toBeNull();
  });

  it("saves explicit filters into vault/icp-grifo.md when clicking 'Save filters to my ICP'", async () => {
    api.memory.list.mockResolvedValue([]);
    api.memory.save.mockResolvedValue({
      id: "doc-new",
      path: ICP_GRIFO_PATH,
      content: "",
      revision: 1,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/app/contas?tab=discovery&state=SC"]}>
          <QueryClientProvider client={qc}>
            <DescobertaPage onOpenAccount={vi.fn()} initialState="SC" />
          </QueryClientProvider>
        </MemoryRouter>,
      );
    });

    const saveBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="descoberta-save-icp"]',
    );
    expect(saveBtn).not.toBeNull();

    await act(async () => {
      saveBtn?.click();
    });

    expect(api.memory.save).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: "user",
        path: ICP_GRIFO_PATH,
        content: expect.stringContaining("SC"),
      }),
    );
    expect(container.querySelector('[data-testid="descoberta-icp-chip"]')).not.toBeNull();
  });
});
