import type { Account } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { searchAccounts } from "./search";

const account = (name: string, domain: string | null): Account => ({
  id: name,
  spaceId: "s",
  name,
  domain,
  segment: null,
  fit: null,
  stage: "discovery",
  hotSignals: 0,
  lastSignal: null,
  lastContactAt: null,
  contactCount: 0,
  committee: [],
  createdByBotId: null,
  createdByUserId: null,
  archivedAt: null,
  createdAt: "",
  updatedAt: "",
});

const accounts = [
  account("Logística Norte", "norte.example"),
  account("Acme", "acme.example"),
  account("Sem domínio", null),
];

describe("searchAccounts", () => {
  it("ignores accents and case", () => {
    expect(searchAccounts(accounts, "LOGISTICA").map((a) => a.name)).toEqual(["Logística Norte"]);
    expect(searchAccounts(accounts, "dominio").map((a) => a.name)).toEqual(["Sem domínio"]);
  });

  it("matches the domain", () => {
    expect(searchAccounts(accounts, "acme.exa").map((a) => a.name)).toEqual(["Acme"]);
  });

  it("returns everything for a blank query", () => {
    expect(searchAccounts(accounts, "   ")).toHaveLength(3);
    expect(searchAccounts(accounts, "")).toHaveLength(3);
  });
});
