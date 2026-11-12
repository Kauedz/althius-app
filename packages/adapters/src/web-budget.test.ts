import { describe, expect, it } from "vitest";
import { overWebBudget, WEB_CALLS_PER_RUN } from "./run-tools-integrations.js";

describe("the web lookups of one run", () => {
  it("allows a fixed share of searches and of page reads, counted apart, and then stops", () => {
    const run = {};
    for (let call = 1; call <= WEB_CALLS_PER_RUN; call += 1) {
      expect(overWebBudget(run, "search")).toBe(false);
    }
    expect(overWebBudget(run, "search")).toBe(true);
    // Page reads have their own share.
    expect(overWebBudget(run, "fetch")).toBe(false);
  });

  it("gives every run its own share", () => {
    const first = {};
    for (let call = 0; call <= WEB_CALLS_PER_RUN; call += 1) overWebBudget(first, "search");
    expect(overWebBudget({}, "search")).toBe(false);
  });
});
