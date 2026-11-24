// @vitest-environment jsdom

import { ICP_GRIFO_PATH } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const memoryDocs = [
  {
    id: "doc-grifo",
    path: ICP_GRIFO_PATH,
    content: "# Grifo de ICP\n\n## Organização Alvo\n- Segmento / Indústria: Logística B2B\n",
    revision: 2,
  },
  {
    id: "doc-topic-1",
    path: "memory/topics/mercado-sp.md",
    content: "# Mercado SP\nForte demanda em Campinas e Guarulhos.",
    revision: 1,
  },
];

const saveSpy = vi.fn().mockResolvedValue({
  id: "doc-grifo",
  path: ICP_GRIFO_PATH,
  content: "",
  revision: 3,
});

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

vi.mock("../../lib/query", () => ({
  useSpaceQueries: () => ({
    memory: {
      list: {
        queryOptions: () => ({
          queryKey: ["memory", "list", "user"],
          queryFn: async () => memoryDocs,
        }),
      },
    },
  }),
}));

vi.mock("../../lib/space-rpc", () => ({
  useSpaceRpc: () => ({
    memory: {
      save: (...args: unknown[]) => saveSpy(...args),
    },
  }),
}));

import { MemoryGrifoPage } from "./memory-grifo-page";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  saveSpy.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("G25 — MemoryGrifoPage", () => {
  it("exibe e salva o Grifo de ICP preenchido e carrega tópicos de memória sob demanda", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryGrifoPage />
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => {
      const segmentInput = container.querySelector<HTMLInputElement>(
        'input[aria-label="Segmento / Indústria"]',
      );
      expect(segmentInput?.value).toBe("Logística B2B");
    });

    // Save ICP Grifo
    const saveBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Salvar Grifo de ICP"),
    );
    expect(saveBtn).toBeDefined();
    await act(async () => {
      saveBtn?.click();
    });
    expect(saveSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        path: ICP_GRIFO_PATH,
        scope: "user",
        expectedRevision: 2,
      }),
    );

    // Switch to Memory Topics tab -> topic body is NOT shown until clicked (on demand)
    const topicsTab = [...container.querySelectorAll('[role="tab"]')].find((b) =>
      b.textContent?.includes("Tópicos de Memória"),
    );
    await act(async () => {
      (topicsTab as HTMLButtonElement | undefined)?.click();
    });
    expect(container.textContent).toContain("Mercado Sp");
    expect(container.textContent).not.toContain("Forte demanda em Campinas");

    // Click topic to load its markdown on demand
    const topicBtn = [...container.querySelectorAll("aside button")].find((b) =>
      b.textContent?.includes("mercado-sp.md"),
    );
    await act(async () => {
      (topicBtn as HTMLButtonElement | undefined)?.click();
    });
    expect(container.textContent).toContain("Forte demanda em Campinas e Guarulhos.");
  });
});
