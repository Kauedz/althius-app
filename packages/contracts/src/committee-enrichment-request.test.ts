import { describe, expect, it } from "vitest";
import {
  CommitteeEnrichmentRequestSchema,
  committeeCreditsForProviders,
  committeeEnrichmentAgentContext,
} from "./committee-enrichment-request.js";

describe("committee enrichment requests", () => {
  it("accepts connected user providers including lusha, tomba, and treg and rejects unknown ones", () => {
    expect(
      CommitteeEnrichmentRequestSchema.safeParse({
        version: 1,
        people: 3,
        providers: { profiles: "lusha", emails: "tomba", phones: "treg" },
      }).success,
    ).toBe(true);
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
        providers: { emails: "unknown_vendor" },
      }).success,
    ).toBe(false);
  });

  it("charges 0 credits by default when using connected user providers", () => {
    expect(committeeCreditsForProviders(3, {})).toBe(0);
    expect(committeeCreditsForProviders(3, { profiles: "apollo", phones: "clay" })).toBe(0);
    expect(
      committeeCreditsForProviders(3, {
        profiles: "all",
        emails: "lusha",
        public: "none",
        phones: "tomba",
      }),
    ).toBe(0);
    expect(
      committeeCreditsForProviders(3, {
        profiles: "none",
        emails: "none",
        public: "none",
        phones: "none",
      }),
    ).toBe(0);
  });

  it("puts the provider choices and cost-approval guidance in private instructions for the model", () => {
    const context = committeeEnrichmentAgentContext({
      version: 1,
      people: 3,
      providers: { emails: "hunter", phones: "none" },
    });
    expect(context).toContain('"people": 3');
    expect(context).toContain('"emails": "hunter"');
    expect(context).toContain("emails: hunter");
    expect(context).toContain("phones: none");
    expect(context).toContain("spends no product credits");
    expect(context).toContain("estimated cost");
    expect(context).toContain("a personal e-mail or mobile phone goes in first");
  });
});
