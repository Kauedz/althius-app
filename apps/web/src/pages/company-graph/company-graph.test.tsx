// @vitest-environment jsdom

import { parseCompanyProfile } from "@althius/contracts";
import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const memoryApi = vi.hoisted(() => ({
  list: vi.fn(async () => []),
  remove: vi.fn(),
  update: vi.fn(),
  save: vi.fn(),
  setVault: vi.fn(),
}));

const botsApi = vi.hoisted(() => ({
  list: vi.fn(async () => [{ id: "orb", name: "Orb", spawnKey: "onboarding:first" }]),
}));

const threadsApi = vi.hoisted(() => ({
  send: vi.fn(async () => ({ runId: "r-1", taskId: "t-1" })),
}));

vi.mock("../../lib/rpc", () => {
  const client = {
    memory: memoryApi,
    bots: botsApi,
    threads: threadsApi,
  };
  return {
    rpc: client,
    rpcForSpace: () => client,
    createSpaceRpc: () => client,
    selectedSpaceId: () => null,
  };
});

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});

import {
  CATEGORY_HEIGHT,
  CATEGORY_WIDTH,
  CENTER_HEIGHT,
  CENTER_WIDTH,
  CompanyGraph,
  CompanyGraphSection,
  computeCompanyGraphLayout,
  curvedEdgePath,
  groupBounds,
  LEAF_HEIGHT,
  litNodeIds,
  nextNodeInDirection,
  nodesOverlap,
  ONBOARDING_CONTINUE_PROMPT,
  SidebarOnboardingChip,
  truncateLeafText,
} from "./index";

const EXAMPLE_MD = `# Empresa Exemplo

Website: https://exemplo.com.br
Setor: Indústria de embalagens

## ICP
- Segmento: indústrias de alimentos e bebidas
- Porte: faturamento entre R$ 20 mi e R$ 200 mi
- Região: Sul e Sudeste
- Gatilho: abertura de nova planta ou linha de produção
- Tecnologia: usa ERP com módulo de compras

## Persona
- Cargo: diretor ou gerente de suprimentos
- Prioridade: reduzir custo de compra sem perder prazo

## Produto
- Embalagem flexível sob medida com prazo de 15 dias

## Dores
- Fornecedor atual atrasa entregas

## Fora do alvo
- Empresas com menos de 10 funcionários

## Processo de compra
- Etapa: diagnóstico com diretor de suprimentos
- Etapa: proposta técnica e análise de fornecedores

## Matriz de complexidade
- Fator: prazo de entrega inferior a 20 dias
- Fator: aprovação de qualidade em duas plantas
`;

let container: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  memoryApi.list.mockReset().mockResolvedValue([]);
  memoryApi.save.mockReset();
  threadsApi.send.mockReset().mockResolvedValue({ runId: "r-1", taskId: "t-1" });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  queryClient.clear();
});

async function settle() {
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function renderWithProviders(node: ReactNode) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await settle();
}

function expectNoOverlap(layout: ReturnType<typeof computeCompanyGraphLayout>) {
  const allBoxes = [
    { x: layout.center.x, y: layout.center.y, w: CENTER_WIDTH, h: CENTER_HEIGHT },
    ...layout.categories.map((c) => ({ x: c.x, y: c.y, w: CATEGORY_WIDTH, h: CATEGORY_HEIGHT })),
    ...layout.leaves.map((l) => ({ x: l.x, y: l.y, w: l.width, h: LEAF_HEIGHT })),
  ];
  for (let i = 0; i < allBoxes.length; i++) {
    for (let j = i + 1; j < allBoxes.length; j++) {
      expect(nodesOverlap(allBoxes[i]!, allBoxes[j]!)).toBe(false);
    }
  }
}

describe("computeCompanyGraphLayout", () => {
  it("computes deterministic positions and prevents node overlaps", () => {
    const profile = parseCompanyProfile(EXAMPLE_MD);
    profile.nodes.icp.push(
      { label: "Volume", text: "compras recorrentes mensais" },
      { label: "Estrutura", text: "equipe própria de qualidade" },
    );
    const first = computeCompanyGraphLayout(profile);
    const second = computeCompanyGraphLayout(profile);
    expect(first).toEqual(second);

    expectNoOverlap(first);
  });

  it("keeps a long list readable: it grows more columns instead of one tall stack", () => {
    const profile = parseCompanyProfile(EXAMPLE_MD);
    for (let i = 0; i < 40; i++) {
      profile.nodes.pains.push({
        label: `Dor ${i}`,
        text: `o fornecedor falha na entrega número ${i}`,
      });
    }
    const layout = computeCompanyGraphLayout(profile);
    expectNoOverlap(layout);

    const pains = layout.leaves.filter((l) => l.category === "pains");
    expect(pains).toHaveLength(41);
    expect(new Set(pains.map((l) => Math.round(l.y))).size).toBeLessThanOrEqual(8);
    // A leaf in a later column hangs off the leaf before it in the same row, not off the category.
    const later = pains[8]!;
    expect(later.fromId).toBe(pains[0]!.id);
    expect(pains[0]!.fromId).toBe("pains");
    // Nothing leaves the plane.
    for (const leaf of layout.leaves) {
      expect(leaf.x - leaf.width / 2).toBeGreaterThanOrEqual(0);
      expect(leaf.x + leaf.width / 2).toBeLessThanOrEqual(layout.width);
      expect(leaf.y - LEAF_HEIGHT / 2).toBeGreaterThanOrEqual(0);
      expect(leaf.y + LEAF_HEIGHT / 2).toBeLessThanOrEqual(layout.height);
    }
  });

  it("bows the categories around the company and keeps both sides in use", () => {
    const layout = computeCompanyGraphLayout(parseCompanyProfile(EXAMPLE_MD));
    expect(layout.categories.some((c) => c.side === -1)).toBe(true);
    expect(layout.categories.some((c) => c.side === 1)).toBe(true);
    for (const category of layout.categories) {
      expect(Math.sign(category.x - layout.center.x)).toBe(category.side);
    }
  });

  it("draws a connector that leaves and arrives horizontally", () => {
    expect(curvedEdgePath(0, 0, 100, 40)).toBe("M0 0C50 0 50 40 100 40");
    expect(curvedEdgePath(100, 40, 0, 0)).toBe("M100 40C50 40 50 0 0 0");
  });

  it("frames a category with its leaves", () => {
    const layout = computeCompanyGraphLayout(parseCompanyProfile(EXAMPLE_MD));
    const box = groupBounds(layout, "icp");
    const category = layout.categories.find((c) => c.id === "icp")!;
    expect(box.x0).toBeLessThan(category.x);
    expect(box.x1).toBeGreaterThan(category.x);
    for (const leaf of layout.leaves.filter((l) => l.category === "icp")) {
      expect(leaf.x).toBeGreaterThan(box.x0);
      expect(leaf.x).toBeLessThan(box.x1);
      expect(leaf.y).toBeGreaterThan(box.y0);
      expect(leaf.y).toBeLessThan(box.y1);
    }
  });

  it("lights a node, the way back to the company and what hangs off it", () => {
    const layout = computeCompanyGraphLayout(parseCompanyProfile(EXAMPLE_MD));
    expect(litNodeIds(layout, null)).toBeNull();
    expect(litNodeIds(layout, "center")).toBeNull();
    expect([...litNodeIds(layout, "persona")!].sort()).toEqual(
      ["center", "persona", "persona-0", "persona-1"].sort(),
    );
    expect([...litNodeIds(layout, "icp-2")!].sort()).toEqual(["center", "icp", "icp-2"].sort());
  });

  it("moves between nodes with the arrow keys", () => {
    const layout = computeCompanyGraphLayout(parseCompanyProfile(EXAMPLE_MD));
    const right = layout.categories.find((c) => c.side === 1)!;
    const left = layout.categories.find((c) => c.side === -1)!;
    expect(nextNodeInDirection(layout, "center", "right")).not.toBeNull();
    expect(nextNodeInDirection(layout, left.id, "right")).not.toBe(left.id);
    // Walking away from the company always ends at an edge of the graph.
    let at: string = right.id;
    for (let step = 0; step < 40; step++) {
      const next = nextNodeInDirection(layout, at, "right");
      if (!next) break;
      at = next;
    }
    expect(nextNodeInDirection(layout, at, "right")).toBeNull();
    expect(nextNodeInDirection(layout, "unknown", "left")).toBeNull();
  });

  it("truncates long leaf text with ellipsis", () => {
    expect(truncateLeafText("Texto curto", 28)).toBe("Texto curto");
    expect(truncateLeafText("Segmento: indústrias de alimentos e bebidas do Brasil", 28)).toBe(
      "Segmento: indústrias de alim…",
    );
  });
});

describe("CompanyGraph & CompanyGraphSection", () => {
  it("renders empty state with 0 counters and starts conversation with Orb", async () => {
    memoryApi.list.mockResolvedValue([]);
    await renderWithProviders(<CompanyGraphSection workspaceName="Workspace Demo" />);

    expect(container.querySelector('[data-testid="graph-center-node"]')?.textContent).toBe(
      "Workspace Demo",
    );
    expect(container.querySelector('[data-testid="graph-category-count-icp"]')?.textContent).toBe(
      "0",
    );
    expect(
      container.querySelector('[data-testid="graph-category-count-buying_process"]')?.textContent,
    ).toBe("0");
    expect(
      container.querySelector('[data-testid="graph-category-count-complexity_matrix"]')
        ?.textContent,
    ).toBe("0");
    expect(container.querySelector('[data-testid="graph-category-count-sector"]')).toBeNull();
    expect(container.querySelector('[data-testid="graph-category-count-website"]')).toBeNull();
    expect(container.querySelector('[data-testid="onboarding-badge"]')?.textContent).toContain(
      "Onboarding 0%",
    );

    const startBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="continue-onboarding-button"]',
    );
    expect(startBtn?.textContent).toContain("Start with Orbe");
    await act(async () => startBtn?.click());

    expect(threadsApi.send).toHaveBeenCalledWith(
      expect.objectContaining({
        botId: "orb",
        text: ONBOARDING_CONTINUE_PROMPT,
      }),
    );
  });

  it("renders categories, leaves, zoom controls, and selects category on click", async () => {
    const profile = parseCompanyProfile(EXAMPLE_MD);
    const onSave = vi.fn(async () => true);

    await renderWithProviders(<CompanyGraph profile={profile} onSaveProfile={onSave} />);

    expect(container.querySelector('[data-testid="graph-center-node"]')?.textContent).toBe(
      "Empresa Exemplo",
    );
    expect(container.querySelector('[data-testid="graph-category-count-icp"]')?.textContent).toBe(
      "5",
    );
    expect(
      container.querySelector('[data-testid="graph-category-count-persona"]')?.textContent,
    ).toBe("2");
    expect(
      container.querySelector('[data-testid="graph-category-count-buying_process"]')?.textContent,
    ).toBe("2");
    expect(
      container.querySelector('[data-testid="graph-category-count-complexity_matrix"]')
        ?.textContent,
    ).toBe("2");
    expect(container.querySelector('[data-testid="onboarding-badge"]')?.textContent).toContain(
      "Onboarding 80%",
    );

    // Zoom controls
    const zoomValue = container.querySelector('[data-testid="graph-zoom-value"]')!;
    const zoomIn = container.querySelector<HTMLButtonElement>('[data-testid="graph-zoom-in"]')!;
    const zoomOut = container.querySelector<HTMLButtonElement>('[data-testid="graph-zoom-out"]')!;
    expect(zoomValue.textContent).toBe("100%");
    await act(async () => zoomIn.click());
    expect(zoomValue.textContent).toBe("110%");
    await act(async () => zoomOut.click());
    expect(zoomValue.textContent).toBe("100%");

    // Clicking a leaf selects its category and shows full items in the side panel
    const firstIcpLeaf = container.querySelector<HTMLButtonElement>(
      '[data-testid="graph-leaf-icp-0"]',
    )!;
    expect(firstIcpLeaf.textContent).toContain("Segmento: indústrias de alim…");
    await act(async () => firstIcpLeaf.click());

    const panel = container.querySelector('[data-testid="company-graph-panel"]')!;
    expect(panel.textContent).toContain("5 items.");
    expect(panel.textContent).toContain("Segmento: indústrias de alimentos e bebidas");
  });

  it("shows the ideal companies the workspace learned, and keeps them out of hand editing", async () => {
    const profile = parseCompanyProfile(EXAMPLE_MD);
    profile.nodes.ideal_companies.push({ label: "Padrão", text: "Setor Plásticos (2 de 3)" });
    profile.nodes.ideal_companies.push({ label: "Acme", text: "Plásticos · Médio" });

    await renderWithProviders(
      <CompanyGraph profile={profile} onSaveProfile={vi.fn(async () => true)} />,
    );

    const category = container.querySelector<HTMLButtonElement>(
      '[data-testid="graph-category-ideal_companies"]',
    )!;
    expect(category).not.toBeNull();
    await act(async () => category.click());
    const panel = container.querySelector('[data-testid="company-graph-panel"]')!;
    expect(panel.textContent).toContain("Ideal companies");
    expect(panel.textContent).toContain("Plásticos · Médio");
    expect(
      panel.querySelector('button[aria-label^="Edit"], button[aria-label^="Delete"]'),
    ).toBeNull();
  });

  it("renders the buying process and complexity matrix as editable graph categories", async () => {
    const profile = parseCompanyProfile(EXAMPLE_MD);
    await renderWithProviders(
      <CompanyGraph profile={profile} onSaveProfile={vi.fn(async () => true)} />,
    );

    const categories = [
      { id: "buying_process", label: "Buying process", item: "diagnóstico com diretor" },
      { id: "complexity_matrix", label: "Complexity matrix", item: "aprovação de qualidade" },
    ] as const;
    for (const category of categories) {
      const button = container.querySelector<HTMLButtonElement>(
        `[data-testid="graph-category-${category.id}"]`,
      )!;
      expect(button).not.toBeNull();
      await act(async () => button.click());
      const panel = container.querySelector('[data-testid="company-graph-panel"]')!;
      expect(panel.textContent).toContain(category.label);
      expect(panel.textContent).toContain(category.item);
      expect(panel.querySelector(`input[aria-label="${category.label}"]`)).not.toBeNull();
    }
  });

  it("hides the onboarding badge when progress reaches 100%", async () => {
    const profile = parseCompanyProfile(EXAMPLE_MD);
    profile.nodes.product.push({ text: "Filme técnico de proteção" });
    profile.nodes.pains.push({ text: "Perda de insumo na linha" });
    profile.nodes.out_of_target.push({ text: "Varejo local" });

    await renderWithProviders(
      <CompanyGraph profile={profile} onSaveProfile={vi.fn(async () => true)} />,
    );

    expect(container.querySelector('[data-testid="onboarding-badge"]')).toBeNull();
  });

  it("allows owner/admin to add, edit, and delete items and handles conflict errors", async () => {
    const existingDoc = {
      id: "doc-company",
      path: "vault/company.md",
      content: EXAMPLE_MD,
      revision: 3,
      scope: "user" as const,
      botId: null,
      updatedAt: new Date().toISOString(),
    };
    memoryApi.list.mockResolvedValue([existingDoc] as never);
    memoryApi.save.mockImplementation(async (req) => ({
      ...existingDoc,
      content: req.content,
      revision: 4,
    }));

    await renderWithProviders(<CompanyGraphSection viewerRole="owner" />);

    // Seleciona Produto
    const productBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="graph-category-product"]',
    )!;
    await act(async () => productBtn.click());

    const panel = container.querySelector('[data-testid="company-graph-panel"]')!;
    expect(panel.textContent).toContain("Embalagem flexível sob medida com prazo de 15 dias");

    // Adiciona um novo item em Produto
    const input = panel.querySelector<HTMLInputElement>('input[aria-label="Product"]')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "Bobina técnica: alta barreira");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addBtn = [...panel.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Add"),
    )!;
    await act(async () => addBtn.click());

    expect(memoryApi.save).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: "doc-company",
        scope: "user",
        path: "vault/company.md",
        expectedRevision: 3,
        content: expect.stringContaining("- Bobina técnica: alta barreira"),
      }),
    );

    // Simula conflito de revisão ao remover item
    memoryApi.save.mockRejectedValueOnce(new ORPCError("CONFLICT"));
    const deleteBtns = panel.querySelectorAll<HTMLButtonElement>('button[aria-label="Delete"]');
    await act(async () => deleteBtns[0]?.click());
    await settle();

    expect(panel.textContent).toContain("Document changed. Reopen to edit the latest version.");
  });

  it("hides editing controls for a Leitor (viewer)", async () => {
    const existingDoc = {
      id: "doc-company",
      path: "vault/company.md",
      content: EXAMPLE_MD,
      revision: 1,
      scope: "user" as const,
      botId: null,
      updatedAt: new Date().toISOString(),
    };
    memoryApi.list.mockResolvedValue([existingDoc] as never);

    await renderWithProviders(<CompanyGraphSection viewerRole="viewer" />);

    const productBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="graph-category-product"]',
    )!;
    await act(async () => productBtn.click());

    const panel = container.querySelector('[data-testid="company-graph-panel"]')!;
    expect(panel.textContent).toContain("Embalagem flexível sob medida com prazo de 15 dias");
    expect(panel.querySelector('input[aria-label="Product"]')).toBeNull();
    expect(panel.querySelector('button[aria-label="Edit"]')).toBeNull();
    expect(panel.querySelector('button[aria-label="Delete"]')).toBeNull();
  });

  it("renders SidebarOnboardingChip when incomplete and opens Orb chat on click", async () => {
    const existingDoc = {
      id: "doc-company",
      path: "vault/company.md",
      content: EXAMPLE_MD,
      revision: 1,
      scope: "user" as const,
      botId: null,
      updatedAt: new Date().toISOString(),
    };
    memoryApi.list.mockResolvedValue([existingDoc] as never);
    const navigate = vi.fn();

    await renderWithProviders(
      <SidebarOnboardingChip
        bots={[{ id: "orb", spawnKey: "onboarding:first" }]}
        navigate={navigate}
      />,
    );

    const badge = container.querySelector<HTMLButtonElement>(
      '[data-testid="sidebar-onboarding-badge"]',
    );
    expect(badge?.textContent).toContain("Onboarding 80%");
    await act(async () => badge?.click());

    expect(threadsApi.send).toHaveBeenCalledWith(
      expect.objectContaining({
        botId: "orb",
        text: ONBOARDING_CONTINUE_PROMPT,
      }),
    );
    expect(navigate).toHaveBeenCalledWith("/app/orb");
  });
});

describe("graph focus and keyboard", () => {
  const node = (id: string) => container.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;
  const edge = (id: string) => container.querySelector<HTMLElement>(`[data-edge-to="${id}"]`)!;

  it("lights the pointed node and its way to the company and dims the rest", async () => {
    const profile = parseCompanyProfile(EXAMPLE_MD);
    await renderWithProviders(
      <CompanyGraph profile={profile} onSaveProfile={vi.fn(async () => true)} />,
    );
    expect(node("icp-0").getAttribute("data-focus")).toBeNull();

    await act(async () => {
      node("icp-1").dispatchEvent(new Event("pointerover", { bubbles: true }));
    });
    expect(node("icp-1").dataset.focus).toBe("hot");
    expect(node("icp").dataset.focus).toBe("hot");
    expect(node("center").dataset.focus).toBe("hot");
    expect(edge("icp-1").dataset.focus).toBe("hot");
    expect(node("icp-0").dataset.focus).toBe("dim");
    expect(node("persona").dataset.focus).toBe("dim");
    expect(edge("persona-0").dataset.focus).toBe("dim");

    await act(async () => {
      node("icp-1").dispatchEvent(new Event("pointerout", { bubbles: true }));
    });
    expect(container.querySelectorAll("[data-focus]")).toHaveLength(0);
  });

  it("keeps a chosen category lit until another is chosen", async () => {
    const profile = parseCompanyProfile(EXAMPLE_MD);
    await renderWithProviders(
      <CompanyGraph profile={profile} onSaveProfile={vi.fn(async () => true)} />,
    );
    await act(async () => node("persona").click());
    expect(node("persona-1").dataset.focus).toBe("hot");
    expect(node("icp-0").dataset.focus).toBe("dim");
    await act(async () => node("center").click());
    expect(container.querySelectorAll("[data-focus]")).toHaveLength(0);
  });

  it("walks to the nearest node with the arrow keys", async () => {
    const profile = parseCompanyProfile(EXAMPLE_MD);
    await renderWithProviders(
      <CompanyGraph profile={profile} onSaveProfile={vi.fn(async () => true)} />,
    );
    const layout = computeCompanyGraphLayout(profile);
    node("center").focus();
    const key = (key: string) =>
      act(async () => {
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
    await key("ArrowRight");
    const first = (document.activeElement as HTMLElement).dataset.nodeId!;
    expect(layout.categories.find((c) => c.id === first)?.side).toBe(1);
    await key("ArrowLeft");
    // The way back never stays put: it lands on another node, to the left of where it was.
    const back = (document.activeElement as HTMLElement).dataset.nodeId!;
    expect(back).not.toBe(first);
  });

  it("keeps the nodes in reading order: the company, then each category with its items", async () => {
    const profile = parseCompanyProfile(EXAMPLE_MD);
    await renderWithProviders(
      <CompanyGraph profile={profile} onSaveProfile={vi.fn(async () => true)} />,
    );
    const order = [...container.querySelectorAll<HTMLElement>("[data-node-id]")].map(
      (el) => el.dataset.nodeId,
    );
    expect(order[0]).toBe("center");
    const icp = order.indexOf("icp");
    expect(order.slice(icp, icp + 6)).toEqual(["icp", "icp-0", "icp-1", "icp-2", "icp-3", "icp-4"]);
  });
});
