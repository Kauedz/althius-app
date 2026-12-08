// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const translate = (parts: unknown, ...values: unknown[]) => {
    if (typeof parts === "string") return parts;
    const strings = parts as TemplateStringsArray;
    return strings.reduce(
      (text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`,
      "",
    );
  };
  return { useLingui: () => ({ t: translate }) };
});

// The app's dropdown opens its own menu; a browser select keeps this test on the node's own behavior.
vi.mock("@althius/ui-web", () => ({
  Input: (props: Record<string, unknown>) => <input {...props} />,
  NativeSelect: (props: Record<string, unknown>) => <select {...props} />,
  NativeSelectOption: (props: Record<string, unknown>) => <option {...props} />,
}));

vi.mock("../../lib/rpc", () => ({
  rpc: { accounts: { list: async () => [] }, contacts: { list: async () => [] } },
}));

import { visibleSignalTypes } from "../../lib/signals/visible-signals";
import { AlthiusNodeBody } from "./workflow-althius-node";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function renderSignal(config: Record<string, unknown>, onConfig = vi.fn()) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root?.render(
      <QueryClientProvider client={client}>
        <AlthiusNodeBody kind="signal" config={config} onConfig={onConfig} />
      </QueryClientProvider>,
    );
  });
  return { host, onConfig };
}

describe("nó Sinal", () => {
  it("mostra a escolha do tipo só quando o escopo é um tipo de sinal", () => {
    const all = renderSignal({ scope: "all" });
    expect(all.host.querySelector('select[aria-label="Kind of signal"]')).toBeNull();
    act(() => root?.unmount());

    const typed = renderSignal({ scope: "type" });
    const picker = typed.host.querySelector<HTMLSelectElement>(
      'select[aria-label="Kind of signal"]',
    );
    expect(picker).not.toBeNull();
    expect(picker?.options.length).toBe(visibleSignalTypes().length + 1);
  });

  it("guarda o tipo escolhido em signalTypeId", () => {
    const first = visibleSignalTypes()[0]!;
    const { host, onConfig } = renderSignal({ scope: "type" });
    const picker = host.querySelector<HTMLSelectElement>('select[aria-label="Kind of signal"]')!;
    act(() => {
      picker.value = first.id;
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onConfig).toHaveBeenCalledWith({ signalTypeId: first.id });
  });
});
