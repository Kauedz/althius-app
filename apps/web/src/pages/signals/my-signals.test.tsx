// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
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

function render(
  monitors: Parameters<typeof MySignals>[0]["monitors"],
  extra: Partial<Parameters<typeof MySignals>[0]> = {},
) {
  act(() =>
    root.render(
      <MemoryRouter>
        <MySignals
          monitors={monitors}
          hotAccounts={3}
          activeSequences={1}
          onToggle={vi.fn(async () => {})}
          {...extra}
        />
      </MemoryRouter>,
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
        cron: "0 9 * * 1-5",
      },
    ]);
    expect(container.textContent).toContain("Active signals");
    expect(container.textContent).toContain("Teste de atendimento (lead oculto)");
    expect(container.textContent).toContain("Orbe");
    expect(container.textContent).toContain("10/11/2026");
  });

  it("says when each run repeats, can run it now, and opens the automations", async () => {
    const onRunNow = vi.fn(async () => {});
    render(
      [
        {
          routineId: "r-1",
          name: "Vagas",
          botName: "Orbe",
          active: true,
          nextRunAt: "2026-11-10",
          cron: "30 17 * * 2,5",
        },
      ],
      { onRunNow, automationsHref: "/app/automations" },
    );
    expect(container.textContent).toContain("17:30");
    expect(container.querySelector('a[href="/app/automations"]')).not.toBeNull();
    const run = container.querySelector<HTMLButtonElement>('[aria-label="Run Vagas now"]');
    await act(async () => run?.click());
    expect(onRunNow).toHaveBeenCalledWith("r-1");
  });

  it("leaves out the counts that are zero, and the whole strip when all are", () => {
    act(() =>
      root.render(
        <MemoryRouter>
          <MySignals monitors={[]} hotAccounts={0} activeSequences={4} onToggle={vi.fn()} />
        </MemoryRouter>,
      ),
    );
    const strip = container.querySelector('[data-testid="signals-kpis"]')?.textContent ?? "";
    expect(strip).toContain("Sequences");
    expect(strip).not.toContain("Hot accounts");
    expect(strip).not.toContain("Active signals");
    act(() =>
      root.render(
        <MemoryRouter>
          <MySignals monitors={[]} hotAccounts={0} activeSequences={0} onToggle={vi.fn()} />
        </MemoryRouter>,
      ),
    );
    expect(container.querySelector('[data-testid="signals-kpis"]')).toBeNull();
  });

  it("shows empty state when there are no monitors", () => {
    render([]);
    expect(container.textContent).toContain("No signals monitored yet");
  });
});
