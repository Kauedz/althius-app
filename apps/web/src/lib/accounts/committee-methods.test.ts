import { describe, expect, it } from "vitest";
import {
  COMMITTEE_METHODS,
  chosenCommitteeProviders,
  isCommitteeProviderOn,
  toggleCommitteeProvider,
} from "./committee-methods";

describe("committee methods and who serves them", () => {
  it("gives each method the providers the product decided", () => {
    expect(Object.fromEntries(COMMITTEE_METHODS.map((m) => [m.id, m.providers]))).toEqual({
      profiles: ["althius", "apollo"],
      emails: ["althius", "clay", "apollo"],
      public: ["althius"],
      phones: ["althius", "apollo"],
    });
  });

  it("always has the Althius intelligence, and an app only once it is connected", () => {
    expect(chosenCommitteeProviders(new Set(), new Set())).toEqual({
      profiles: ["althius"],
      emails: ["althius"],
      public: ["althius"],
      phones: ["althius"],
    });
    expect(chosenCommitteeProviders(new Set(), new Set(["apollo", "clay"]))).toEqual({
      profiles: ["althius", "apollo"],
      emails: ["althius", "clay", "apollo"],
      public: ["althius"],
      phones: ["althius", "apollo"],
    });
  });

  it("switches one provider off in one method and leaves the same provider on in the others", () => {
    const off = toggleCommitteeProvider(new Set(), "emails", "apollo");
    const chosen = chosenCommitteeProviders(off, new Set(["apollo"]));
    expect(chosen.emails).toEqual(["althius"]);
    expect(chosen.profiles).toEqual(["althius", "apollo"]);
    expect(chosen.phones).toEqual(["althius", "apollo"]);
    // Switching it on again.
    expect(
      chosenCommitteeProviders(
        toggleCommitteeProvider(off, "emails", "apollo"),
        new Set(["apollo"]),
      ).emails,
    ).toEqual(["althius", "apollo"]);
  });

  it("turns a newly connected app on without the person doing anything", () => {
    const off = toggleCommitteeProvider(new Set(), "profiles", "althius");
    expect(isCommitteeProviderOn(off, new Set(), "profiles", "apollo")).toBe(false);
    expect(isCommitteeProviderOn(off, new Set(["apollo"]), "profiles", "apollo")).toBe(true);
  });

  it("never reports an app that is not connected as on, even when the person never switched it off", () => {
    expect(isCommitteeProviderOn(new Set(), new Set(), "phones", "apollo")).toBe(false);
    // The platform looks for phones too, with or without an app.
    expect(isCommitteeProviderOn(new Set(), new Set(), "phones", "althius")).toBe(true);
  });
});
