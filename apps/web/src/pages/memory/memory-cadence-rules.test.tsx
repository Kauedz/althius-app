// @vitest-environment jsdom

import { CADENCE_RULES_PATH } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let docs: Array<{ id: string; path: string; content: string; revision: number }> = [];
const saveSpy = vi.fn().mockResolvedValue({});

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    useLingui: () => ({ t, i18n: { locale: "pt-BR" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});

vi.mock("../../lib/query", () => ({
  useSpaceQueries: () => ({
    memory: {
      list: {
        queryOptions: () => ({
          queryKey: ["memory", "list", "user"],
          queryFn: async () => docs,
        }),
      },
    },
  }),
}));

vi.mock("../../lib/space-rpc", () => ({
  useSpaceRpc: () => ({ memory: { save: (...args: unknown[]) => saveSpy(...args) } }),
}));

import { CadenceRulesEditor } from "./memory-cadence-rules";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  saveSpy.mockClear();
  docs = [];
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={qc}>
        <CadenceRulesEditor />
      </QueryClientProvider>,
    );
  });
  await vi.waitFor(() =>
    expect(container.querySelector('[data-testid="memory-cadence-rules"]')).not.toBeNull(),
  );
}

const values = () =>
  [...container.querySelectorAll<HTMLInputElement>("li input")].map((input) => input.value);

describe("CadenceRulesEditor", () => {
  it("offers the starter rules until the workspace saves its own, and says they win over the default style", async () => {
    await mount();
    expect(container.textContent).toContain("uma regra daqui vence o jeito padrão do escritor");
    expect(values()).toContain("Sem travessão");
    expect(values()).toContain("Intervalo de 2 a 5 dias entre mensagens");

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="memory-cadence-save"]')?.click();
    });
    expect(saveSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: "user",
        path: CADENCE_RULES_PATH,
        content: expect.stringContaining("- Sem travessão"),
      }),
    );
  });

  it("shows the saved rules, adds one and saves the document with its revision", async () => {
    docs = [
      {
        id: "doc-1",
        path: CADENCE_RULES_PATH,
        content:
          "# Regras de cadência\n\n## Escrita\n- Sem travessão\n\n## Fluxo\n- Nunca no mesmo dia\n",
        revision: 4,
      },
    ];
    await mount();
    expect(values()).toEqual(["Sem travessão", "Nunca no mesmo dia"]);
    expect(container.querySelector('[data-testid="memory-cadence-save"]')).toBeNull();

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Nova regra"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "Sem link na primeira mensagem");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      input?.closest("form")?.requestSubmit();
    });
    expect(values()).toContain("Sem link na primeira mensagem");

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="memory-cadence-save"]')?.click();
    });
    expect(saveSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: "doc-1",
        expectedRevision: 4,
        content: expect.stringContaining("- Sem link na primeira mensagem"),
      }),
    );
  });
});
