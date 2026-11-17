import { describe, expect, it } from "vitest";
import { BRAZIL_STATES } from "./brazil-states-list.js";
import { DiscoveryCriteriaSchema } from "./discovery-rounds.js";
import {
  adQueriesForCnaes,
  criteriaForSegment,
  DISCOVERY_SEGMENTS,
  resolveSegment,
  segmentAdQueries,
  segmentAdTerms,
  segmentById,
  segmentCnaes,
  segmentForCnaes,
} from "./discovery-segments.js";

describe("the segments a search can pick", () => {
  it("has a unique id, a Portuguese name, an industry, CNAEs, concise ad queries and words for each", () => {
    const ids = DISCOVERY_SEGMENTS.map((segment) => segment.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const segment of DISCOVERY_SEGMENTS) {
      expect(segment.pt.length).toBeGreaterThan(2);
      expect(segment.industry.length).toBeGreaterThan(2);
      expect(segment.terms.length).toBeGreaterThan(2);
      expect(segment.adQueries.length).toBeGreaterThan(0);
      for (const query of segment.adQueries) {
        expect(query.trim().split(/\s+/).length).toBeLessThanOrEqual(2);
      }
      expect(segment.cnaes.length).toBeGreaterThan(0);
    }
  });

  it("fills a valid search from one pick", () => {
    const criteria = criteriaForSegment("construction");
    expect(criteria).toEqual({
      segment: "construction",
      industry: "Construction",
      query: "construção civil obras construtora",
    });
    expect(DiscoveryCriteriaSchema.safeParse(criteria).success).toBe(true);
  });

  it("names the segments of sales teams and of legal work for the signal suggestions", () => {
    expect(segmentById("sales")).toMatchObject({
      id: "sales",
      pt: "Times de vendas B2B",
      industry: "Sales Enablement",
    });
    expect(segmentById("legal")).toMatchObject({
      id: "legal",
      pt: "Jurídico e jurimetria",
      industry: "Legal Services",
    });
    expect(DiscoveryCriteriaSchema.safeParse(criteriaForSegment("sales")).success).toBe(true);
    expect(DiscoveryCriteriaSchema.safeParse(criteriaForSegment("legal")).success).toBe(true);
  });

  it("finds a segment by id and says nothing for an unknown one", () => {
    expect(segmentById("engineering")?.pt).toBe("Engenharia");
    expect(segmentById("nope")).toBeUndefined();
    expect(segmentById(undefined)).toBeUndefined();
  });

  it("is enough to describe a search on its own", () => {
    expect(DiscoveryCriteriaSchema.safeParse({ segment: "construction" }).success).toBe(true);
  });

  it("resolves Portuguese or English segment labels, CNAEs and inferred segments", () => {
    expect(resolveSegment("Indústria")?.id).toBe("manufacturing");
    expect(resolveSegment("industria")?.id).toBe("manufacturing");
    expect(resolveSegment("Industrial Manufacturing")?.id).toBe("manufacturing");
    expect(segmentCnaes("legal")).toEqual(["6911", "6912"]);
    expect(segmentForCnaes(["6911701"])?.id).toBe("legal");
    expect(segmentForCnaes(["4930202"])?.id).toBe("logistics");
    expect(segmentAdTerms("legal")).toBe("advocacia");
    expect(segmentAdQueries("software")).toEqual(["software", "sistema erp"]);
    expect(adQueriesForCnaes(["6201501", "6920601"])).toEqual([
      "software",
      "contabilidade",
      "sistema erp",
      "bpo financeiro",
    ]);
    expect(adQueriesForCnaes(["9602501"]).length).toBeGreaterThan(0);
  });
});

describe("the states of Brazil", () => {
  it("lists all 27 with their names", () => {
    expect(BRAZIL_STATES).toHaveLength(27);
    expect(BRAZIL_STATES.find((state) => state.code === "SP")?.name).toBe("São Paulo");
    expect(BRAZIL_STATES.find((state) => state.code === "DF")?.name).toBe("Distrito Federal");
  });
});
