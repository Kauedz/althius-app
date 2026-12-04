import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";
import { redeemRefusal } from "./credit-codes";

describe("redeemRefusal", () => {
  it("reads the reason the server gave for a refused code", () => {
    expect(redeemRefusal(new ORPCError("CONFLICT", { message: "redeemed_before" }))).toBe(
      "redeemed_before",
    );
    expect(redeemRefusal(new ORPCError("TOO_MANY_REQUESTS", { message: "rate_limited" }))).toBe(
      "rate_limited",
    );
  });

  it("knows nothing of other failures", () => {
    expect(redeemRefusal(new Error("network down"))).toBeNull();
    expect(redeemRefusal("invalid")).toBeNull();
  });
});
