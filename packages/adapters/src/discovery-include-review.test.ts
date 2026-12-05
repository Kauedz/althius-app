import { isReviewCandidate } from "@althius/contracts";
import { describe, expect, it } from "vitest";

describe("isReviewCandidate", () => {
  it("treats an explicit review bucket as review", () => {
    expect(isReviewCandidate({ qualification: { bucket: "review" } })).toBe(true);
  });

  it("does not treat a qualified bucket as review", () => {
    expect(
      isReviewCandidate({
        qualification: { bucket: "qualified" },
        match: { method: "cnpj", confidence: 80, tier: "medium" },
      }),
    ).toBe(false);
  });

  it("treats a medium match without a bucket as review", () => {
    expect(isReviewCandidate({ match: { method: "name", confidence: 60, tier: "medium" } })).toBe(
      true,
    );
  });
});
