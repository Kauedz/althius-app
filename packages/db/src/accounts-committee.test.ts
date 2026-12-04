import { describe, expect, it } from "vitest";
import { type AccountRowWithRelations, toAccountDto } from "./accounts.js";

const NOW = new Date("2026-10-31T12:00:00.000Z");

function row(contacts: AccountRowWithRelations["contacts"]): AccountRowWithRelations {
  return {
    id: "acc-1",
    spaceId: "ws",
    name: "Acme",
    domain: null,
    segment: null,
    fit: null,
    stage: "discovery",
    wonAt: null,
    createdByBotId: null,
    createdByUserId: null,
    assignedUserId: null,
    archivedAt: null,
    legalIdentifier: null,
    registryData: null,
    location: null,
    socialLinks: null,
    crmName: null,
    crmUrl: null,
    sentToCrmAt: null,
    crmCheckedAt: null,
    receitaCheckedAt: null,
    nextStepAt: null,
    nextStepNote: null,
    createdAt: NOW,
    updatedAt: NOW,
    contacts,
    signals: [],
    interactions: [],
  };
}

describe("the committee of an account", () => {
  it("counts the people added by hand and the accepted ones, not the suggested", () => {
    const dto = toAccountDto(
      row([
        { id: "c1", name: "Manual", photo: null, linkedinUrl: null, committeeStatus: null },
        {
          id: "c2",
          name: "Accepted",
          photo: "data:image/png;base64,AA==",
          linkedinUrl: null,
          committeeStatus: "accepted",
        },
        {
          id: "c3",
          name: "Suggested",
          photo: null,
          linkedinUrl: null,
          committeeStatus: "suggested",
        },
      ]),
      NOW,
    );
    expect(dto.committee).toEqual([
      { name: "Manual", photo: null },
      { name: "Accepted", photo: "data:image/png;base64,AA==" },
    ]);
    expect(dto.contactCount).toBe(2);
  });
});
