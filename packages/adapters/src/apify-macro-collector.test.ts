import { describe, expect, it, vi } from "vitest";
import { EnrichmentCallError } from "./enrichment.js";
import type { DiscoveryCriteria } from "@althius/contracts";
import { DiscoveryCriteriaSchema } from "@althius/contracts";
import type { DiscoveryProvider, FoundCompany, SearchStats } from "./discovery-provider.js";
import {
  apifyMacroFailureCode,
  searchWithSourceChain,
  withApifyMacroFallback,
} from "./apify-macro-collector.js";

const criteria: DiscoveryCriteria = DiscoveryCriteriaSchema.parse({
  signal: "abertura-de-vagas",
  query: "contabilidade",
});

const acme: FoundCompany = { name: "Acme Contábil", cnpj: "12345678000190" };

const provider = (
  impl: DiscoveryProvider["search"],
): DiscoveryProvider => ({ search: vi.fn(impl) });

describe("apifyMacroFailureCode", () => {
  it("maps payment and configuration refusals", () => {
    expect(apifyMacroFailureCode(new EnrichmentCallError("out_of_balance", "unpaid", 402))).toBe(
      "apify_out_of_balance",
    );
    expect(apifyMacroFailureCode(new EnrichmentCallError("not_configured", "no key", 401))).toBe(
      "apify_not_configured",
    );
    expect(apifyMacroFailureCode(new Error("Apify is not connected"))).toBe("apify_not_connected");
    expect(apifyMacroFailureCode(new Error("MONTHLY_TOTAL_USAGE_HARD_LIMIT_EXCEEDED"))).toBe(
      "apify_out_of_balance",
    );
    expect(apifyMacroFailureCode(new Error("boom"))).toBe("apify_unavailable");
  });
});

describe("searchWithSourceChain", () => {
  it("returns Apify rows when the macro collector works", async () => {
    const apify = provider(async () => [acme]);
    const fallback = provider(async () => []);
    const stats: SearchStats[] = [];
    const rows = await searchWithSourceChain(
      [
        { name: "apify", provider: apify },
        { name: "fallback", provider: fallback },
      ],
      criteria,
      5,
      undefined,
      (s) => stats.push(s),
    );
    expect(rows).toEqual([acme]);
    expect(fallback.search).not.toHaveBeenCalled();
    expect(stats.at(-1)?.sourceFailure).toBeUndefined();
  });

  it("falls back when Apify is out of balance and does not call that a source failure after success", async () => {
    const apify = provider(async () => {
      throw new EnrichmentCallError("out_of_balance", "The data service refused for payment.", 402);
    });
    const fallback = provider(async () => [acme]);
    const stats: SearchStats[] = [];
    const rows = await searchWithSourceChain(
      [
        { name: "apify", provider: apify },
        { name: "fallback", provider: fallback },
      ],
      criteria,
      5,
      undefined,
      (s) => stats.push(s),
    );
    expect(rows).toEqual([acme]);
    expect(fallback.search).toHaveBeenCalledOnce();
    expect(stats.at(-1)?.sourceFailure).toBeUndefined();
  });

  it("falls back when Apify returns nothing, and reports sourceFailure only when both fail", async () => {
    const apify = provider(async (_c, _l, _cost, onStats) => {
      onStats?.({ returned: 0, named: 0, inPlace: 0, sourceFailure: "apify_empty" });
      return [];
    });
    const fallback = provider(async (_c, _l, _cost, onStats) => {
      onStats?.({ returned: 0, named: 0, inPlace: 0, sourceFailure: "jobs_source_missing" });
      return [];
    });
    const stats: SearchStats[] = [];
    const rows = await searchWithSourceChain(
      [
        { name: "apify", provider: apify },
        { name: "fallback", provider: fallback },
      ],
      criteria,
      5,
      undefined,
      (s) => stats.push(s),
    );
    expect(rows).toEqual([]);
    expect(stats.at(-1)?.sourceFailure).toBe("jobs_source_missing");
  });

  it("reports a failure when every collector is missing, never a silent empty list", async () => {
    const stats: SearchStats[] = [];
    const rows = await searchWithSourceChain([], criteria, 5, undefined, (s) => stats.push(s), undefined, "jobs_source_missing");
    expect(rows).toEqual([]);
    expect(stats.at(-1)?.sourceFailure).toBe("jobs_source_missing");
  });
});

describe("withApifyMacroFallback", () => {
  it("skips a missing Apify provider and uses the wired fallback", async () => {
    const fallback = provider(async () => [acme]);
    const wrapped = withApifyMacroFallback({ fallback, missingCode: "jobs_source_missing" });
    expect(await wrapped.search(criteria, 3)).toEqual([acme]);
  });
});
