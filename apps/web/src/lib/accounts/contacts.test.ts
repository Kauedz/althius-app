import type { Contact } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { searchContacts, sortContacts } from "./contacts";

function contact(name: string, role: string | null, accountName: string): Contact {
  return {
    id: name,
    accountId: accountName,
    accountName,
    name,
    role,
    email: null,
    phone: null,
    linkedinUrl: null,
    committeeRole: null,
    committeeStatus: null,
    createdAt: "",
  };
}

const contacts = [
  contact("Rita Souza", "CFO", "Beta Cargas"),
  contact("Ana Lima", "Diretora de Logística", "Acme"),
  contact("Bruno Reis", null, "Acme"),
];
const names = (list: Contact[]) => list.map((item) => item.name);

describe("searchContacts", () => {
  it("searches name, role and company, ignoring accents and case", () => {
    expect(names(searchContacts(contacts, "rita"))).toEqual(["Rita Souza"]);
    expect(names(searchContacts(contacts, "logistica"))).toEqual(["Ana Lima"]);
    expect(names(searchContacts(contacts, "ACME"))).toEqual(["Ana Lima", "Bruno Reis"]);
  });

  it("returns everything for a blank query", () => {
    expect(searchContacts(contacts, "  ")).toHaveLength(3);
  });
});

describe("sortContacts", () => {
  it("sorts by name by default", () => {
    expect(names(sortContacts(contacts, "name"))).toEqual(["Ana Lima", "Bruno Reis", "Rita Souza"]);
  });

  it("sorts by company, then name", () => {
    expect(names(sortContacts(contacts, "company"))).toEqual([
      "Ana Lima",
      "Bruno Reis",
      "Rita Souza",
    ]);
  });

  it("sorts by role with the missing ones last", () => {
    expect(names(sortContacts(contacts, "role"))).toEqual(["Rita Souza", "Ana Lima", "Bruno Reis"]);
  });

  it("does not change the list it receives", () => {
    const list = [...contacts];
    sortContacts(list, "company");
    expect(names(list)).toEqual(names(contacts));
  });
});
