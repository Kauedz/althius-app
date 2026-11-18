// @vitest-environment jsdom

import type { Candidate, Round } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  discovery: {
    list: vi.fn(),
    exclusions: vi.fn(),
    rounds: vi.fn(),
    updateRound: vi.fn(),
    runRound: vi.fn(),
    send: vi.fn(),
    dismiss: vi.fn(),
    exclude: vi.fn(),
  },
  lgpd: { status: vi.fn(), accept: vi.fn() },
  accounts: { list: vi.fn() },
}));

vi.mock("../../lib/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});

import { DiscoveryResultsCard } from "./discovery-results-card";

const roundFixture = (over: Partial<Round> = {}): Round => ({
  id: "round-1",
  name: "Engenharia SP",
  criteria: { country: "BR", state: "SP" },
  frequency: "manual",
  maxResults: 10,
  enabled: true,
  nextRunAt: null,
  lastRunAt: "2026-11-10T12:00:00.000Z",
  lastRunStatus: "ok",
  lastRunFound: 0,
  lastRunStats: { returned: 5, named: 3, inPlace: 2, added: 2 },
  runRequested: false,
  createdByBotId: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  ...over,
});

const candidateFixture = (over: Partial<Candidate> = {}): Candidate => ({
  id: "cand-1",
  name: "Empresa Alpha",
  domain: "alpha.example.com",
  legalIdentifier: null,
  segment: null,
  location: {
    street: "Rua Exemplo",
    number: "100",
    city: "Campinas",
    state: "SP",
    country: "BR",
    source: "manual",
  },
  reason: "Engenharia SP",
  description: null,
  employees: null,
  taxRegime: null,
  profile: null,
  source: "round",
  roundId: "round-1",
  status: "new",
  accountId: null,
  createdByBotId: null,
  createdByUserId: null,
  createdAt: "2026-11-10T12:01:00.000Z",
  ...over,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  api.discovery.rounds.mockResolvedValue([roundFixture()]);
  api.discovery.list.mockResolvedValue([candidateFixture()]);
  api.discovery.exclusions.mockResolvedValue([]);
  api.discovery.send.mockResolvedValue({ accountId: "acc-1" });
  api.discovery.dismiss.mockResolvedValue({});
  api.discovery.exclude.mockResolvedValue({});
  api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: false });
  api.lgpd.accept.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: true });
  api.accounts.list.mockResolvedValue([]);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  for (const group of Object.values(api)) for (const fn of Object.values(group)) fn.mockReset();
});

async function mount(props: { roundId?: string; since?: string } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <DiscoveryResultsCard
            roundId={props.roundId ?? "round-1"}
            since={props.since ?? "2026-11-10T12:00:00.000Z"}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

const button = (label: string, within: ParentNode = container) =>
  [...within.querySelectorAll("button")].find((item) => item.textContent?.trim() === label);

describe("DiscoveryResultsCard", () => {
  it("1. shows searching spinner when round is runRequested and no lines", async () => {
    api.discovery.rounds.mockResolvedValue([roundFixture({ runRequested: true })]);
    api.discovery.list.mockResolvedValue([]);
    await mount();

    expect(container.textContent).toContain("Searching for companies…");
    expect(container.querySelector("table")).toBeNull();
  });

  it("2. filters candidates by roundId and fallback since for legacy candidates", async () => {
    const since = "2026-11-10T12:00:00.000Z";
    api.discovery.rounds.mockResolvedValue([
      roundFixture({ id: "round-1", name: "Engenharia SP" }),
    ]);
    api.discovery.list.mockResolvedValue([
      candidateFixture({ id: "c1", roundId: "round-1", createdAt: "2026-11-10T12:05:00.000Z" }),
      candidateFixture({ id: "c2", roundId: "round-1", createdAt: "2026-11-10T12:06:00.000Z" }),
      candidateFixture({ id: "c3", roundId: "round-other", createdAt: "2026-11-10T12:07:00.000Z" }),
      candidateFixture({
        id: "c4",
        roundId: null,
        reason: "Engenharia SP",
        source: "round",
        createdAt: "2026-11-10T11:59:00.000Z",
      }),
      candidateFixture({
        id: "c5",
        roundId: null,
        reason: "Engenharia SP",
        source: "round",
        createdAt: "2026-11-10T12:02:00.000Z",
      }),
    ]);

    await mount({ roundId: "round-1", since });

    const rows = container.querySelectorAll("tbody tr");
    // c1, c2 (with round-1) and c5 (null roundId, matching name, >= since) should match; c3 and c4 should not.
    expect(rows).toHaveLength(3);
    expect(container.querySelector('[data-testid="discovery-result-c1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="discovery-result-c2"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="discovery-result-c5"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="discovery-result-c3"]')).toBeNull();
    expect(container.querySelector('[data-testid="discovery-result-c4"]')).toBeNull();
  });

  it("3. calls dismiss and exclude when clicked for new candidate", async () => {
    api.discovery.list.mockResolvedValue([candidateFixture({ id: "cand-new", status: "new" })]);
    await mount();

    const dismissBtn = button("Dismiss");
    expect(dismissBtn).toBeDefined();
    await act(async () => dismissBtn?.click());
    expect(api.discovery.dismiss).toHaveBeenCalledWith({ id: "cand-new" });

    const excludeBtn = button("Exclude");
    expect(excludeBtn).toBeDefined();
    await act(async () => excludeBtn?.click());
    expect(api.discovery.exclude).toHaveBeenCalledWith({ id: "cand-new" });
  });

  it("4. opens LgpdDialog when sending to accounts without consent, then accepts and sends", async () => {
    api.discovery.list.mockResolvedValue([candidateFixture({ id: "cand-new", status: "new" })]);
    api.lgpd.status.mockResolvedValue({ kind: "discovery_send", version: "v1", accepted: false });
    await mount();

    const sendBtn = button("Send to Accounts");
    expect(sendBtn).toBeDefined();
    await act(async () => sendBtn?.click());

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(api.discovery.send).not.toHaveBeenCalled();

    const agreeBtn = button("Agree", dialog ?? document.body);
    expect(agreeBtn).toBeDefined();
    await act(async () => agreeBtn?.click());

    expect(api.lgpd.accept).toHaveBeenCalledWith({ kind: "discovery_send", remember: false });
    expect(api.discovery.send).toHaveBeenCalledWith({ id: "cand-new" });
  });

  it("5. shows Dismissed with no buttons and In Accounts with link to /app/contas/<id>", async () => {
    api.discovery.list.mockResolvedValue([
      candidateFixture({ id: "c-dismissed", status: "dismissed" }),
      candidateFixture({ id: "c-sent", status: "sent", accountId: "acc-123" }),
    ]);
    await mount();

    expect(container.textContent).toContain("Dismissed");
    const dismissedRow = container.querySelector('[data-testid="discovery-result-c-dismissed"]');
    expect(dismissedRow?.querySelectorAll("button")).toHaveLength(0);

    const sentRow = container.querySelector('[data-testid="discovery-result-c-sent"]');
    const link = sentRow?.querySelector('a[href="/app/contas/acc-123"]');
    expect(link).not.toBeNull();
    expect(link?.textContent).toBe("In Accounts");
  });

  it("6. shows empty message from useRoundLabels when lastRunStatus is empty and returned is 0", async () => {
    api.discovery.rounds.mockResolvedValue([
      roundFixture({
        lastRunStatus: "empty",
        lastRunStats: { returned: 0, named: 0, inPlace: 0, added: 0 },
      }),
    ]);
    api.discovery.list.mockResolvedValue([]);
    await mount();

    expect(container.textContent).toContain("Nothing found with these filters in the chosen place");
  });

  it("6b. says which filter left the companies out when the run tells", async () => {
    api.discovery.rounds.mockResolvedValue([
      roundFixture({
        lastRunStatus: "empty",
        lastRunStats: {
          returned: 8,
          named: 0,
          inPlace: 0,
          added: 0,
          left: { size: 7, no_site: 1 },
        },
      }),
    ]);
    api.discovery.list.mockResolvedValue([]);
    await mount();

    expect(container.textContent).toContain(
      "Nothing found: of 8 listed, 7 are registered with another size",
    );
  });

  it("7. shows text-destructive when lastRunStatus is error", async () => {
    api.discovery.rounds.mockResolvedValue([
      roundFixture({
        lastRunStatus: "error",
      }),
    ]);
    api.discovery.list.mockResolvedValue([]);
    await mount();

    const errorMsg = container.querySelector(".text-destructive");
    expect(errorMsg).not.toBeNull();
    expect(errorMsg?.textContent).toContain("Last run failed");
  });

  it("8. shows role=alert when discovery.list query fails", async () => {
    api.discovery.list.mockRejectedValue(new Error("Network failed"));
    await mount();

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("Couldn't load the companies");
  });

  it("9. shows Size not confirmed when profile.sizeUnconfirmed is true", async () => {
    api.discovery.list.mockResolvedValue([
      candidateFixture({
        profile: {
          sizeUnconfirmed: true,
        },
      }),
    ]);
    await mount();

    expect(container.textContent).toContain("Size not confirmed");
  });

  it("10. does not show provider names (treg, apify, blitz, crawl4ai)", async () => {
    api.discovery.list.mockResolvedValue([
      candidateFixture({
        name: "Empresa Exemplo",
        location: { city: "Campinas", state: "SP", country: "BR", source: "manual" },
      }),
    ]);
    await mount();

    const allText = container.textContent ?? "";
    expect(allText).not.toMatch(/treg|apify|blitz|crawl4ai/i);
  });

  it("10b. keeps only high-confidence matches in the verified table and moves medium/unconfirmed to Não confirmadas", async () => {
    api.discovery.list.mockResolvedValue([
      candidateFixture({
        id: "cand-high",
        name: "Viasoft",
        legalIdentifier: "13284396000198",
        profile: { match: { method: "site_footer", confidence: 92, tier: "high" } },
      }),
      candidateFixture({
        id: "cand-brand",
        name: "Calima ERP",
        legalIdentifier: "06376436000166",
        profile: {
          match: {
            method: "site_footer",
            confidence: 70,
            tier: "medium",
            note: "marca/produto",
          },
        },
      }),
    ]);
    await mount();

    const verifiedRows = [...container.querySelectorAll("tbody tr")];
    expect(verifiedRows).toHaveLength(1);
    expect(verifiedRows[0]?.textContent).toContain("Viasoft");
    expect(verifiedRows[0]?.textContent).toContain("Verified");

    const unconfirmed = container.querySelector('[data-testid="discovery-unconfirmed"]');
    expect(unconfirmed?.textContent).toContain("Unconfirmed (1)");
    expect(unconfirmed?.textContent).toContain("Calima ERP");
    expect(unconfirmed?.textContent).toContain("Brand/product");
  });

  it("11. uses table-fixed layout and keeps action cells sticky to stay visible", async () => {
    api.discovery.list.mockResolvedValue([
      candidateFixture({
        id: "cand-fixed",
        name: "Empresa Exemplo",
        status: "new",
      }),
    ]);
    await mount();

    const table = container.querySelector("table");
    expect(table).not.toBeNull();
    expect(table?.className).toContain("table-fixed");

    const headerActions = container.querySelector("thead th:last-child");
    expect(headerActions?.className).toContain("sticky");
    expect(headerActions?.className).toContain("right-0");
    expect(headerActions?.className).toContain("bg-card");

    const rowActions = container.querySelector("tbody tr td:last-child");
    expect(rowActions?.className).toContain("sticky");
    expect(rowActions?.className).toContain("right-0");
    expect(rowActions?.className).toContain("bg-card");
  });

  it("12. displays cnpj and confirmed size when present", async () => {
    api.discovery.list.mockResolvedValue([
      candidateFixture({
        id: "cand-full",
        name: "GRUPO VR",
        domain: "grupovr.com.br",
        legalIdentifier: "13266729000156",
        profile: { size: "me" } as never,
        status: "new",
      }),
    ]);
    await mount();

    expect(container.textContent).toContain("13.266.729/0001-56");
    expect(container.textContent).toContain("Micro (ME)");
  });

  it("13. shows the companies already confirmed while the search runs, with what it is doing", async () => {
    api.discovery.rounds.mockResolvedValue([
      roundFixture({
        runRequested: true,
        running: true,
        lastRunStats: {
          returned: 20,
          named: 3,
          inPlace: 3,
          added: 1,
          stage: "map",
          place: "São Paulo",
        },
      }),
    ]);
    await mount();

    expect(container.textContent).toContain("Looking for companies in São Paulo…");
    expect(container.querySelector('[data-testid="discovery-result-cand-1"]')).not.toBeNull();
  });

  it("14. says how many of the number asked came and widens to the region in one click, at the cost shown", async () => {
    const round = roundFixture({
      criteria: {
        country: "BR",
        cities: ["São Paulo - SP"],
        cnaes: ["6911701"],
        strictPlace: true,
      },
      lastRunFound: 1,
      lastRunStats: {
        returned: 20,
        named: 1,
        inPlace: 1,
        added: 1,
        left: { not_in_registry: 9, size: 7 },
      },
    });
    api.discovery.rounds.mockResolvedValue([round]);
    api.discovery.updateRound.mockResolvedValue({});
    api.discovery.runRound.mockResolvedValue({});
    await mount();

    expect(container.textContent).toContain("Found 1 of 10.");
    expect(container.textContent).toContain(
      "Reserves 10 credits; only the new companies found are charged.",
    );
    // Where the companies were lost stays behind the details.
    expect(container.textContent).not.toContain("could not be confirmed in the registry");
    await act(async () => button("See details")?.click());
    expect(container.textContent).toContain("9 could not be confirmed in the registry");

    await act(async () => button("Widen to Grande São Paulo")?.click());
    expect(api.discovery.updateRound).toHaveBeenCalledWith({
      id: "round-1",
      criteria: { country: "BR", cities: ["São Paulo - SP"], cnaes: ["6911701"] },
    });
    expect(api.discovery.runRound).toHaveBeenCalledWith({ id: "round-1", credits: 10 });
  });

  it("15. offers to loosen the filter that left the most out when the place was already widened", async () => {
    api.discovery.rounds.mockResolvedValue([
      roundFixture({
        criteria: { country: "BR", cities: ["São Paulo - SP"], cnaes: ["6911701"], sizes: ["me"] },
        lastRunFound: 1,
        lastRunStats: {
          returned: 20,
          named: 1,
          inPlace: 1,
          added: 1,
          widenedTo: "Grande São Paulo",
          left: { not_in_registry: 9, size: 7 },
        },
      }),
    ]);
    await mount();

    expect(button("Include every size")).toBeDefined();
    await act(async () => button("See details")?.click());
    expect(container.textContent).toContain("Also looked in Grande São Paulo.");
  });
});
