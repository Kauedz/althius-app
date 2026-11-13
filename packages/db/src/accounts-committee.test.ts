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
    crmName: null,
    crmUrl: null,
    sentToCrmAt: null,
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
        { name: "Manual", committeeStatus: null },
        { name: "Accepted", committeeStatus: "accepted" },
        { name: "Suggested", committeeStatus: "suggested" },
      ]),
      NOW,
    );
    expect(dto.committee).toEqual(["Manual", "Accepted"]);
    expect(dto.contactCount).toBe(2);
  });
});
