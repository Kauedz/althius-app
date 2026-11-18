// @vitest-environment jsdom
import type { ComputerCostSummary } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const flagState = { enabled: false };
const computerSummary = vi.fn<() => Promise<ComputerCostSummary>>();

vi.mock("../lib/bootstrap", () => ({
  getComputerCostMeteringEnabled: () => flagState.enabled,
  subscribeComputerCostMeteringEnabled: () => () => {},
}));

vi.mock("../lib/rpc", () => ({
  rpc: {
    usage: {
      computerSummary: () => computerSummary(),
    },
  },
}));

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((acc, part, idx) => acc + part + String(values[idx] ?? ""), ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

import { AdminComputerCostCard } from "./AdminComputerCostCard";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <QueryClientProvider client={client}>
        <AdminComputerCostCard />
      </QueryClientProvider>,
    );
  });
}

describe("AdminComputerCostCard (F13)", () => {
  beforeEach(() => {
    flagState.enabled = false;
    computerSummary.mockReset();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(async () => {
    await act(async () => {
      root?.unmount();
    });
    container?.remove();
    root = null;
    container = null;
  });

  it("renders nothing and does not query RPC when COMPUTER_COST_METERING_ENABLED is false", async () => {
    await renderCard();
    expect(container!.querySelector('[data-testid="computer-cost-card"]')).toBeNull();
    expect(computerSummary).not.toHaveBeenCalled();
  });

  it("renders provider estimates, budget alert, >6h open sessions, and endReason when enabled", async () => {
    flagState.enabled = true;
    computerSummary.mockResolvedValue({
      monthKey: "2026-05",
      estimateOnly: true,
      totalHours: 12.5,
      totalCostUsd: 82.0,
      hoursCapMonth: 50,
      costCapUsdMonth: 100,
      byProvider: [{ kind: "e2b", runs: 2, hours: 12.5, costUsd: 82.0, hasRate: true }],
      byBot: [{ botId: "b1", botName: "Scout", hours: 12.5, costUsd: 82.0, approximate: true }],
      openRunsOver6h: [
        {
          id: "r1",
          computerId: "c1",
          kind: "e2b",
          startedAt: "2026-05-01T00:00:00.000Z",
          endedAt: null,
          endReason: null,
          hours: 7,
          costUsd: 1.16,
          openOver6h: true,
        },
      ],
      recentRuns: [
        {
          id: "r2",
          computerId: "c1",
          kind: "docker",
          startedAt: "2026-05-01T00:00:00.000Z",
          endedAt: "2026-05-01T01:00:00.000Z",
          endReason: "idle",
          hours: 1,
          costUsd: 0,
          openOver6h: false,
        },
      ],
      creditBudget: {
        budgetUsd: 100,
        estimatedSpentUsd: 82,
        remainingUsd: 18,
        remainingPercent: 18,
        alertPercent: 20,
        lowCredit: true,
        estimateOnly: true,
      },
    });

    await renderCard();
    await vi.waitFor(() => {
      const card = container!.querySelector('[data-testid="computer-cost-card"]');
      expect(card).not.toBeNull();
      expect(card!.textContent).toContain("Computer usage (estimate)");
    });
    const card = container!.querySelector('[data-testid="computer-cost-card"]');
    expect(card!.textContent).toContain("Low estimated credit");
    expect(card!.textContent).toContain("open over 6 hours");
    expect(card!.textContent).toContain("docker · idle");
    expect(card!.textContent).toContain("~ Scout");
  });
});
