import type { Contact } from "@althius/contracts";

export type ContactOrder = "name" | "company" | "role";

function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Matches the person's name, role or company, ignoring accents and case; a blank query keeps everything. */
export function searchContacts(contacts: Contact[], query: string): Contact[] {
  const needle = fold(query);
  if (!needle) return contacts;
  return contacts.filter((contact) =>
    [contact.name, contact.role ?? "", contact.accountName].some((value) =>
      fold(value).includes(needle),
    ),
  );
}

const byName = (a: Contact, b: Contact) => fold(a.name).localeCompare(fold(b.name));

/** A new list, sorted; the missing roles go last and ties break by name. */
export function sortContacts(contacts: Contact[], order: ContactOrder): Contact[] {
  const compare =
    order === "company"
      ? (a: Contact, b: Contact) =>
          fold(a.accountName).localeCompare(fold(b.accountName)) || byName(a, b)
      : order === "role"
        ? (a: Contact, b: Contact) => {
            if (!a.role || !b.role) return Number(!a.role) - Number(!b.role) || byName(a, b);
            return fold(a.role).localeCompare(fold(b.role)) || byName(a, b);
          }
        : byName;
  return [...contacts].sort(compare);
}
