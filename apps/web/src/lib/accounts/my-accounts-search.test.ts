import type { Account, Contact } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { myAccountsAndContacts, searchMyAccounts } from "./my-accounts-search";

const account = (id: string, name: string, assignedUserId: string | null) =>
  ({ id, name, domain: null, assignedUserId }) as unknown as Account;
const contact = (id: string, name: string, accountId: string, accountName: string) =>
  ({ id, name, role: "CEO", accountId, accountName }) as unknown as Contact;

const accounts = [
  account("a1", "Ploomes", "me"),
  account("a2", "Lavivi Engenharia", "me"),
  account("a3", "Evolut Trading", "someone-else"),
  account("a4", "Sem dono", null),
];
const contacts = [
  contact("c1", "Larissa Santos", "a1", "Ploomes"),
  contact("c2", "João da Lavivi", "a2", "Lavivi Engenharia"),
  contact("c3", "Larissa de Outra Conta", "a3", "Evolut Trading"),
];

describe("searching the person's own accounts", () => {
  it("only knows the accounts assigned to the person and the contacts of those accounts", () => {
    const mine = myAccountsAndContacts(accounts, contacts, "me");
    expect(mine.accounts.map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(mine.contacts.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(myAccountsAndContacts(accounts, contacts, null)).toEqual({ accounts: [], contacts: [] });
  });

  it("finds companies and contacts by name, ignoring case and accents", () => {
    const mine = myAccountsAndContacts(accounts, contacts, "me");
    expect(searchMyAccounts(mine, "ploomes").accounts.map((a) => a.name)).toEqual(["Ploomes"]);
    expect(searchMyAccounts(mine, "JOAO").contacts.map((c) => c.name)).toEqual(["João da Lavivi"]);
    // A contact of someone else's account never shows, even with the same first name.
    expect(searchMyAccounts(mine, "larissa").contacts.map((c) => c.id)).toEqual(["c1"]);
    expect(searchMyAccounts(mine, "evolut")).toEqual({ accounts: [], contacts: [] });
    expect(searchMyAccounts(mine, "  ")).toEqual({ accounts: [], contacts: [] });
  });
});
