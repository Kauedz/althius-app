// @vitest-environment jsdom

import { COMPANY_PROFILE_PATH, ICP_GRIFO_PATH } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const memoryDocs = [
  {
    id: "doc-profile",
    path: COMPANY_PROFILE_PATH,
    content: "# Empresa Teste\n\n## ICP\n- Importadoras recorrentes em SP\n",
    revision: 1,
  },
  {
    id: "doc-grifo",
    path: ICP_GRIFO_PATH,
    content: "# Grifo de ICP\n\n## Organização Alvo\n- Segmento / Indústria: Logística B2B\n",
    revision: 2,
  },
];

const sendSpy = vi.fn().mockResolvedValue({ message: { id: "m1" } });
const navigateSpy = vi.fn();

vi.mock("react-router-dom", async (importOriginal) => {
  const mod = await importOriginal<typeof import("react-router-dom")>();
  return {
    ...mod,
    useNavigate: () => navigateSpy,
  };
});

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

vi.mock("../company-graph", () => ({
  CompanyGraphSection: () => <div data-testid="mock-company-graph">Real Company Graph</div>,
  findPrimaryBotId: (bots: Array<{ id: string }>) => bots[0]?.id ?? null,
}));

vi.mock("../KnowledgeSection", () => ({
  SpaceMemorySection: () => <div data-testid="mock-space-memory">Real Workspace Memory</div>,
  SpaceKnowledgeSection: () => <div data-testid="mock-space-files">Arquivos</div>,
}));

vi.mock("../../lib/query", () => ({
  useSpaceQueries: () => ({
    memory: {
      list: {
        queryOptions: () => ({
          queryKey: ["memory", "list", "user"],
          queryFn: async () => memoryDocs,
        }),
      },
      listFacts: {
        queryOptions: () => ({
          queryKey: ["memory", "listFacts"],
          queryFn: async () => [],
        }),
      },
    },
    bots: {
      list: {
        queryOptions: () => ({
          queryKey: ["bots", "list"],
          queryFn: async () => [{ id: "orbe", name: "Orbe" }],
        }),
      },
    },
  }),
}));

vi.mock("../../lib/space-rpc", () => ({
  useSpaceRpc: () => ({
    threads: {
      send: (...args: unknown[]) => sendSpy(...args),
    },
  }),
}));

import { subscribeCopilotOpen } from "../../lib/copilot-context";
import { buildGrillMePrompt, MemoryGrifoPage } from "./memory-grifo-page";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  sendSpy.mockClear();
  navigateSpy.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("MemoryGrifoPage", () => {
  it("includes the complexity matrix in the Grill me prompt with and without a website", () => {
    expect(buildGrillMePrompt("https://exemplo.com.br")).toContain("Complexity Matrix");
    expect(buildGrillMePrompt("")).toContain("Complexity Matrix");
  });

  it("renders inline ICP form, opens Copilot inline without navigating away, and opens section sheets", async () => {
    const copilotSpy = vi.fn();
    const unsubscribe = subscribeCopilotOpen(copilotSpy);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <MemoryRouter>
          <QueryClientProvider client={qc}>
            <MemoryGrifoPage />
          </QueryClientProvider>
        </MemoryRouter>,
      );
    });

    await vi.waitFor(() => {
      expect(container.querySelector('[data-testid="memory-icp-tab"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="mock-company-graph"]')).not.toBeNull();
      // One card per section, each with how much of it is filled (11 fields total including exclusions).
      expect(container.querySelector('[data-testid="memory-card-icp"]')?.textContent).toContain(
        "1/11",
      );
    });

    // Fill company website and start Grill me interview inline via Copilot drawer
    const siteInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Company website"]',
    );
    expect(siteInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(siteInput, "https://exemplo.com.br");
      siteInput?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const grillBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="memory-grill-me-button"]',
    );
    expect(grillBtn).not.toBeNull();
    await act(async () => {
      grillBtn?.click();
    });

    expect(copilotSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining("https://exemplo.com.br"),
        autoSend: true,
      }),
    );
    // Never ejects the user out of /app/memoria to /app/orbe.
    expect(navigateSpy).not.toHaveBeenCalled();
    unsubscribe();

    // The five section cards remain visible; clicking notes opens the real notes sheet.
    expect(
      [...container.querySelectorAll('[data-testid^="memory-card-"]')]
        .map((card) => card.getAttribute("data-testid"))
        .filter((id) => id !== "memory-card-grill-me")
        .sort(),
    ).toEqual([
      "memory-card-cadence",
      "memory-card-files",
      "memory-card-icp",
      "memory-card-notes",
      "memory-card-personas",
    ]);
    expect(container.querySelector('[data-testid="memory-card-notes"]')?.textContent).toContain(
      "2",
    );
    expect(document.body.querySelector('[data-testid="mock-space-memory"]')).toBeNull();
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="memory-card-notes"]')?.click();
    });
    expect(document.body.querySelector('[data-testid="mock-space-memory"]')).not.toBeNull();
  });
});
