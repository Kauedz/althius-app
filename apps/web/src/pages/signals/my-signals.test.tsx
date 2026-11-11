// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    useLingui: () => ({ t, i18n: { locale: "pt-BR" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});

import { MySignals } from "./my-signals";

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

function render(monitors: Parameters<typeof MySignals>[0]["monitors"]) {
  act(() =>
    root.render(
      <MySignals
        monitors={monitors}
        hotAccounts={3}
        activeSequences={1}
        onToggle={vi.fn(async () => {})}
      />,
    ),
  );
}

describe("MySignals", () => {
  it("renders active signals count, hot accounts, and sequences", () => {
    render([
      {
        routineId: "r-1",
        name: "Teste de atendimento (lead oculto)",
        botName: "Orbe",
        active: true,
        nextRunAt: "2026-11-10",
      },
    ]);
    expect(container.textContent).toContain("Active signals");
    expect(container.textContent).toContain("Teste de atendimento (lead oculto)");
    expect(container.textContent).toContain("Orbe");
    expect(container.textContent).toContain("10/11/2026");
  });

  it("shows empty state when there are no monitors", () => {
    render([]);
    expect(container.textContent).toContain("No signals monitored yet");
  });
});
