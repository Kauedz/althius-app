import { describe, expect, it } from "vitest";
import {
  CommitteeEnrichmentRequestSchema,
  committeeCreditsForProviders,
  committeeEnrichmentAgentContext,
} from "./committee-enrichment-request.js";

describe("committee enrichment requests", () => {
  it("accepts one provider for each capability and rejects unknown ones", () => {
    expect(
      CommitteeEnrichmentRequestSchema.safeParse({
        version: 1,
        people: 3,
        providers: { emails: "hunter", phones: "none" },
      }).success,
    ).toBe(true);
    expect(
      CommitteeEnrichmentRequestSchema.safeParse({
        version: 1,
        people: 3,
        providers: { emails: "lusha" },
      }).success,
    ).toBe(false);
  });

  it("counts credits only for the Althius capabilities", () => {
    expect(committeeCreditsForProviders(3, {})).toBe(27);
    expect(committeeCreditsForProviders(3, { profiles: "apollo", phones: "clay" })).toBe(6);
    expect(
      committeeCreditsForProviders(3, {
        profiles: "all",
        emails: "hunter",
        public: "none",
        phones: "none",
      }),
    ).toBe(15);
    expect(
      committeeCreditsForProviders(3, {
        profiles: "none",
        emails: "none",
        public: "none",
        phones: "none",
      }),
    ).toBe(0);
  });

  it("puts the provider choices in private instructions for the model", () => {
    const context = committeeEnrichmentAgentContext({
      version: 1,
      people: 3,
      providers: { emails: "hunter", phones: "none" },
    });
    expect(context).toContain('"people": 3');
    expect(context).toContain('"emails": "hunter"');
    expect(context).toContain("emails: hunter");
    expect(context).toContain("phones: none");
    expect(context).toContain("spend no product credits");
    expect(context).toContain("a personal e-mail or mobile phone goes in first");
  });
});
