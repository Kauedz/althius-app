// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import {
  COMMITTEE_METHODS,
  chosenCommitteeProviders,
  committeeProvidersKey,
  readCommitteeProviders,
  writeCommitteeProviders,
} from "./committee-methods";

describe("committee methods and who serves them", () => {
  it("gives each method the providers the product decided", () => {
    expect(Object.fromEntries(COMMITTEE_METHODS.map((m) => [m.id, m.providers]))).toEqual({
      profiles: ["althius", "apollo", "clay"],
      emails: ["althius", "apollo", "clay", "hunter"],
      public: ["althius"],
      phones: ["althius", "apollo", "clay"],
    });
    expect(COMMITTEE_METHODS.map((m) => m.combine)).toEqual([true, true, false, true]);
  });

  it("uses Althius Intelligence by default, until the person chooses otherwise", () => {
    expect(chosenCommitteeProviders({}, new Set())).toEqual({
      profiles: ["althius"],
      emails: ["althius"],
      public: ["althius"],
      phones: ["althius"],
    });
  });

  it("uses one chosen provider in one method and leaves the others alone", () => {
    const providers = { emails: "hunter" as const };
    expect(chosenCommitteeProviders(providers, new Set(["hunter"]))).toEqual({
      profiles: ["althius"],
      emails: ["hunter"],
      public: ["althius"],
      phones: ["althius"],
    });
    expect(chosenCommitteeProviders(providers, new Set())).toEqual({
      profiles: ["althius"],
      emails: [],
      public: ["althius"],
      phones: ["althius"],
    });
  });

  it("combines Althius with every connected app when the person asks for all", () => {
    expect(
      chosenCommitteeProviders(
        { profiles: "all", emails: "all" },
        new Set(["apollo", "clay", "hunter"]),
      ),
    ).toEqual({
      profiles: ["althius", "apollo", "clay"],
      emails: ["althius", "apollo", "clay", "hunter"],
      public: ["althius"],
      phones: ["althius"],
    });
  });

  it("skips a capability when the person chooses none, and never uses an unconnected app", () => {
    expect(chosenCommitteeProviders({ public: "none" }, new Set())).toEqual({
      profiles: ["althius"],
      emails: ["althius"],
      public: [],
      phones: ["althius"],
    });
    expect(chosenCommitteeProviders({ phones: "hunter" }, new Set()).phones).toEqual([]);
  });

  it("stores choices per space and ignores bad stored data", () => {
    window.localStorage.clear();
    expect(readCommitteeProviders("space-1")).toEqual({});
    writeCommitteeProviders("space-1", { emails: "hunter", public: "none" });
    expect(readCommitteeProviders("space-1")).toEqual({ emails: "hunter", public: "none" });
    expect(readCommitteeProviders("space-2")).toEqual({});
    expect(committeeProvidersKey("space-1")).toBe("althius:committee-providers:space-1");
    window.localStorage.setItem(committeeProvidersKey("space-1"), "not json");
    expect(readCommitteeProviders("space-1")).toEqual({});
  });
});
