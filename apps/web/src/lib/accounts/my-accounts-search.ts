import type { Account, Contact } from "@althius/contracts";
import { searchContacts } from "./contacts";
import { searchAccounts } from "./search";

/** The accounts assigned to the person, and the contacts of those accounts. */
export function myAccountsAndContacts(
  accounts: readonly Account[],
  contacts: readonly Contact[],
  userId: string | null | undefined,
): { accounts: Account[]; contacts: Contact[] } {
  if (!userId) return { accounts: [], contacts: [] };
  const mine = accounts.filter((account) => account.assignedUserId === userId);
  const ids = new Set(mine.map((account) => account.id));
  return { accounts: mine, contacts: contacts.filter((contact) => ids.has(contact.accountId)) };
}

/** What a search finds among the person's own accounts and the contacts of those accounts, by name. */
export function searchMyAccounts(
  mine: { accounts: Account[]; contacts: Contact[] },
  query: string,
  limit = 5,
): { accounts: Account[]; contacts: Contact[] } {
  if (!query.trim()) return { accounts: [], contacts: [] };
  return {
    accounts: searchAccounts(mine.accounts, query).slice(0, limit),
    contacts: searchContacts(mine.contacts, query).slice(0, limit),
  };
}
