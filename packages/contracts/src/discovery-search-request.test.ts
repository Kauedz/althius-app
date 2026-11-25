import { describe, expect, it } from "vitest";
import {
  DISCOVERY_SEARCH_REQUEST_VERSION,
  DiscoverySearchRequestSchema,
  discoverySearchAgentContext,
  discoverySearchSummary,
  filtersToSearchRequest,
} from "./discovery-search-request.js";

describe("discovery-search-request", () => {
  it("builds a search request from filters with exact count and confirmed flag", () => {
    const req = filtersToSearchRequest(
      {
        roles: ["SDR", "BDR"],
        postedWithin: "3d",
        signal: "abertura-de-vagas",
        state: "sp",
        cities: ["São Paulo", "Campinas"],
        sizes: ["epp", "demais"],
        simples: "no",
        mei: "no",
        hasWebsite: true,
        hasPhone: true,
      },
      {
        exactCount: 10,
        alreadyConfirmed: true,
        signalLabel: "Vagas de emprego",
      },
    );

    expect(req.version).toBe(DISCOVERY_SEARCH_REQUEST_VERSION);
    expect(req.exactCount).toBe(10);
    expect(req.alreadyConfirmed).toBe(true);
    expect(req.state).toBe("SP");
    expect(req.cities).toEqual(["São Paulo", "Campinas"]);
    expect(req.jobRoles).toEqual(["SDR", "BDR"]);
    expect(req.postedWithin).toBe("3d");
    expect(req.signalId).toBe("abertura-de-vagas");
    expect(req.signalLabel).toBe("Vagas de emprego");
    expect(req.sizes).toEqual(["epp", "demais"]);
    expect(req.simples).toBe("no");
    expect(req.mei).toBe("no");
    expect(req.hasWebsite).toBe(true);
    expect(req.hasPhone).toBe(true);
    expect(req.excludeAlreadyInAccounts).toBe(true);
    expect(req.excludeDismissedAndSimilar).toBe(true);

    const validated = DiscoverySearchRequestSchema.parse(req);
    expect(validated).toEqual(req);
  });

  it("parses the explicit-proceed flag only when the person chose it", () => {
    const filters = { roles: ["Tech Lead"], cnaes: ["56.10-1"] };
    const first = filtersToSearchRequest(filters, { exactCount: 10 });
    expect(first).not.toHaveProperty("proceedDespiteImplausible");
    expect(DiscoverySearchRequestSchema.parse(first)).not.toHaveProperty(
      "proceedDespiteImplausible",
    );

    const agreed = filtersToSearchRequest(filters, {
      exactCount: 10,
      proceedDespiteImplausible: true,
    });
    expect(DiscoverySearchRequestSchema.parse(agreed).proceedDespiteImplausible).toBe(true);
    expect(discoverySearchAgentContext(agreed)).toContain("pass proceedDespiteImplausible: true");
  });

  it("produces a concise summary string", () => {
    const req = filtersToSearchRequest(
      {
        roles: ["SDR"],
        state: "SP",
      },
      { exactCount: 10 },
    );
    expect(discoverySearchSummary(req)).toBe("Search: 10 companies · SP · SDR job openings");

    const reqWithCities = filtersToSearchRequest(
      {
        state: "SP",
        cities: ["Campinas"],
        cnaes: ["6201501"],
      },
      { exactCount: 5 },
    );
    expect(discoverySearchSummary(reqWithCities)).toBe(
      "Search: 5 companies · SP (Campinas) · CNAE 6201501",
    );

    const reqWithSegmentAndSignal = filtersToSearchRequest(
      {
        state: "SP",
        segment: "tecnologia",
        roles: ["SDR"],
      },
      { exactCount: 10, segmentLabel: "Tecnologia" },
    );
    expect(discoverySearchSummary(reqWithSegmentAndSignal)).toBe(
      "Search: 10 companies · SP · Tecnologia · SDR job openings",
    );

    const reqWithPostedWithin = filtersToSearchRequest(
      {
        roles: ["SDR"],
        postedWithin: "48h",
        state: "SP",
      },
      { exactCount: 10 },
    );
    expect(discoverySearchSummary(reqWithPostedWithin)).toBe(
      "Search: 10 companies · SP · SDR job openings · posted within 48h",
    );

    const reqWithQuery = filtersToSearchRequest(
      {
        query: "importadoras de alimentos",
        state: "SP",
      },
      { exactCount: 10 },
    );
    expect(DiscoverySearchRequestSchema.parse(reqWithQuery).query).toBe(
      "importadoras de alimentos",
    );
    expect(discoverySearchSummary(reqWithQuery)).toBe(
      "Search: 10 companies · SP · importadoras de alimentos",
    );
  });

  it("produces hidden agentContext instructions with JSON and constraints", () => {
    const req = filtersToSearchRequest(
      {
        roles: ["Closer"],
        postedWithin: "7d",
        state: "RJ",
      },
      { exactCount: 5, alreadyConfirmed: true },
    );
    const context = discoverySearchAgentContext(req);

    expect(context).toContain("DISCOVERY SEARCH REQUEST (v2):");
    expect(context).toContain('"exactCount": 5');
    expect(context).toContain('"alreadyConfirmed": true');
    expect(context).toContain("Target exact count: Find exactly 5 companies");
    expect(context).toContain('Never say "up to 5" or "até 5"');
    expect(context).toContain("One call does it all: call discovery_search once");
    expect(context).toContain(
      "If the request has postedWithin, pass it unchanged in discovery_search",
    );
    expect(context).toContain('"postedWithin": "7d"');
    expect(context).toContain("not the date the company opened");
    expect(context).toContain("When absent, 30d is the default");
    expect(context).toContain("Never search with the person's connected apps");
    expect(context).toContain(
      "Exclusions: Strictly exclude companies that already exist in Accounts",
    );
    expect(context).toContain("Already confirmed: The user already clicked 'Start search'");
    expect(context).toContain("discovery_search");
    expect(context).toContain("discovery_round_list");
  });
});
