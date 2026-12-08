import { describe, expect, it } from "vitest";
import {
  HOT_SIGNAL_SCORE,
  temperatureForHeatScore,
  temperatureForSignalScore,
  WARM_SIGNAL_SCORE,
} from "./signal-temperature.js";

describe("temperatureForSignalScore", () => {
  it("is hot from 60, warm from 25, cold below", () => {
    expect(temperatureForSignalScore(100)).toBe("hot");
    expect(temperatureForSignalScore(HOT_SIGNAL_SCORE)).toBe("hot");
    expect(temperatureForSignalScore(59)).toBe("warm");
    expect(temperatureForSignalScore(WARM_SIGNAL_SCORE)).toBe("warm");
    expect(temperatureForSignalScore(24)).toBe("cold");
    expect(temperatureForSignalScore(0)).toBe("cold");
  });

  it("clamps nothing: a score above 100 is still hot, a negative one still cold", () => {
    expect(temperatureForSignalScore(120)).toBe("hot");
    expect(temperatureForSignalScore(-5)).toBe("cold");
  });
});

describe("temperatureForHeatScore", () => {
  it("maps 3 to hot, 2 to warm, 1 or null to cold", () => {
    expect(temperatureForHeatScore(3)).toBe("hot");
    expect(temperatureForHeatScore(2)).toBe("warm");
    expect(temperatureForHeatScore(1)).toBe("cold");
    expect(temperatureForHeatScore(null)).toBe("cold");
    expect(temperatureForHeatScore(undefined)).toBe("cold");
  });
});
