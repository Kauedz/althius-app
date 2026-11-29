import { describe, expect, it } from "vitest";
import {
  nextOnboardingStep,
  ONBOARDING_STEPS,
  onboardingOptionId,
  parseOnboardingOptionId,
} from "./onboarding.js";

describe("onboarding options", () => {
  it("round-trips the answers a card can give", () => {
    expect(parseOnboardingOptionId(onboardingOptionId("next", "welcome"))).toEqual({
      action: "next",
      step: "welcome",
    });
    expect(parseOnboardingOptionId(onboardingOptionId("skipall"))).toEqual({ action: "skipall" });
    expect(parseOnboardingOptionId(onboardingOptionId("start"))).toEqual({ action: "start" });
  });

  it("leaves any other choice to the card it belongs to", () => {
    expect(parseOnboardingOptionId("day")).toBeNull();
    expect(parseOnboardingOptionId("step:explode")).toBeNull();
  });
});

describe("onboarding steps", () => {
  it("walks each track in order and ends", () => {
    expect(nextOnboardingStep("owner", null)).toBe(ONBOARDING_STEPS.owner[0]);
    expect(nextOnboardingStep("owner", "welcome")).toBe("site");
    expect(nextOnboardingStep("owner", "icp")).toBe("discovery");
    expect(nextOnboardingStep("owner", "bots")).toBeNull();
    expect(nextOnboardingStep("member", "welcome")).toBe("connect");
    expect(nextOnboardingStep("member", "connect")).toBeNull();
    expect(nextOnboardingStep("member", "nope")).toBeNull();
  });
});
