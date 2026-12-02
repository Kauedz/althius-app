// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSignalAutomationGraph } from "./signal-workflow-builder";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { CustomSignalDialog } from "./custom-signal-dialog";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function typeField(label: string, value: string) {
  const el = document.body.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `[aria-label="${label}"]`,
  );
  if (!el) throw new Error(`Missing field: ${label}`);
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(proto.prototype, "value")?.set;
  await act(async () => {
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("CustomSignalDialog & buildSignalAutomationGraph", () => {
  it("reveals watchUrl progressively for page_watch and submits structured custom signal", async () => {
    const onCreate = vi.fn(async (values) => ({
      id: "cs-1",
      spaceId: "space-1",
      name: values.name,
      description: values.description,
      sources: values.sources,
      keywords: values.keywords,
      rubricPrompt: values.rubricPrompt,
      watchUrl: values.watchUrl,
      scheduleCron: values.scheduleCron,
      timezone: "America/Sao_Paulo",
      active: true,
      workflowId: null,
      createdByUserId: "u-1",
      createdAt: "2026-12-02T12:00:00Z",
      updatedAt: "2026-12-02T12:00:00Z",
    }));

    await act(async () => {
      root.render(<CustomSignalDialog open onOpenChange={vi.fn()} onCreate={onCreate} />);
    });

    expect(document.body.querySelector('[aria-label="URL to monitor"]')).toBeNull();

    await typeField("Signal name", "Novo centro de distribuição");
    await typeField("Keywords", "galpão logístico, expansão");
    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-testid="custom-signal-source-pncp"]')
        ?.click();
      document.body
        .querySelector<HTMLButtonElement>('[data-testid="custom-signal-source-page_watch"]')
        ?.click();
    });

    expect(document.body.querySelector('[aria-label="URL to monitor"]')).not.toBeNull();
    await typeField("URL to monitor", "https://exemplo.com.br/noticias");

    await act(async () => {
      document.body
        .querySelector<HTMLButtonElement>('[data-testid="custom-signal-submit"]')
        ?.click();
    });

    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Novo centro de distribuição",
        sources: ["open_web", "pncp", "page_watch"],
        keywords: ["galpão logístico", "expansão"],
        watchUrl: "https://exemplo.com.br/noticias",
      }),
    );
  });

  it("builds a valid 4-node DAG connecting signal trigger -> bot -> approval -> output", () => {
    const graph = buildSignalAutomationGraph({
      signalName: "Contratos públicos",
      signalKind: "pncp_contract",
      botId: "bot-1",
    });
    expect(graph.nodes.map((n) => n.kind)).toEqual(["trigger", "agent", "approval", "output"]);
    expect(graph.edges).toHaveLength(3);
    expect(graph.nodes[0]?.config).toEqual(
      expect.objectContaining({ triggerKind: "signal", signalTypeId: "pncp_contract" }),
    );
  });
});
