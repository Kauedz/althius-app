// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import {
  COMMITTEE_METHODS,
  choiceFor,
  chosenCommitteeProviders,
  committeeProvidersKey,
  readCommitteeProviders,
  writeCommitteeProviders,
} from "./committee-methods";

describe("committee methods and who serves them", () => {
  it("gives each method the BYOK providers decided by G28 and keeps public records free", () => {
    expect(Object.fromEntries(COMMITTEE_METHODS.map((m) => [m.id, m.providers]))).toEqual({
      profiles: ["apollo", "clay", "lusha", "tomba", "treg", "kipflow", "speedio"],
      emails: ["apollo", "clay", "hunter", "lusha", "tomba", "treg", "kipflow", "speedio"],
      public: ["althius"],
      phones: ["apollo", "clay", "lusha", "tomba", "treg", "speedio"],
    });
    expect(COMMITTEE_METHODS.map((m) => m.combine)).toEqual([true, true, false, true]);
  });

  it("treats a provider saved earlier but no longer offered, such as Driva.io, as every connected one", () => {
    const saved = { profiles: "driva" as const };
    expect(choiceFor(saved, "profiles")).toBe("all");
    expect(chosenCommitteeProviders(saved, new Set(["kipflow"])).profiles).toEqual(["kipflow"]);
  });

  it("never falls back to operator Althius intelligence outside public records when no BYOK apps are connected", () => {
    expect(chosenCommitteeProviders({}, new Set())).toEqual({
      profiles: [],
      emails: [],
      public: ["althius"],
      phones: [],
    });
  });

  it("uses one chosen connected provider in one method and leaves the others on connected providers", () => {
    const providers = { emails: "hunter" as const };
    expect(chosenCommitteeProviders(providers, new Set(["hunter", "kipflow"]))).toEqual({
      profiles: ["kipflow"],
      emails: ["hunter"],
      public: ["althius"],
      phones: [],
    });
    expect(chosenCommitteeProviders(providers, new Set())).toEqual({
      profiles: [],
      emails: [],
      public: ["althius"],
      phones: [],
    });
  });

  it("combines every connected BYOK app when the person asks for all", () => {
    expect(
      chosenCommitteeProviders(
        { profiles: "all", emails: "all", phones: "all" },
        new Set(["apollo", "clay", "hunter", "speedio"]),
      ),
    ).toEqual({
      profiles: ["apollo", "clay", "speedio"],
      emails: ["apollo", "clay", "hunter", "speedio"],
      public: ["althius"],
      phones: ["apollo", "clay", "speedio"],
    });
  });

  it("skips a capability when the person chooses none, and never uses an unconnected app", () => {
    expect(chosenCommitteeProviders({ public: "none" }, new Set())).toEqual({
      profiles: [],
      emails: [],
      public: [],
      phones: [],
    });
    expect(chosenCommitteeProviders({ phones: "hunter" }, new Set(["hunter"])).phones).toEqual([]);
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
