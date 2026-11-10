import type { Account, Contact } from "@althius/contracts";

/** The same columns whether the file starts from the companies or from the people: one line per person. */
const HEADER = [
  "Company",
  "Website",
  "Segment",
  "Fit",
  "Hot signals",
  "Last signal",
  "Contact",
  "Role",
  "Email",
  "Phone",
  "LinkedIn",
];
const FORMULA_START = /^[=+\-@\t\r]/;

/** A spreadsheet runs a cell that starts like a formula, so such text gets an apostrophe in front. */
function cell(value: string | number | null): string {
  if (value === null) return "";
  const text = typeof value === "number" ? String(value) : value;
  const safe = typeof value === "string" && FORMULA_START.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

function line(account: Account | undefined, contact: Contact | undefined): string {
  return [
    account?.name ?? contact?.accountName ?? null,
    account?.domain ?? null,
    account?.segment ?? null,
    account?.fit ?? null,
    account?.hotSignals ?? null,
    account?.lastSignal?.phrase ?? null,
    contact?.name ?? null,
    contact?.role ?? null,
    contact?.email ?? null,
    contact?.phone ?? null,
    contact?.linkedinUrl ?? null,
  ]
    .map(cell)
    .join(",");
}

/**
 * The accounts as CSV, header first, lines separated by CRLF. A company with people takes one line for each of them,
 * so the file imports back with the people under their company; one without people takes a single line.
 */
export function accountsToCsv(accounts: Account[], contacts: readonly Contact[] = []): string {
  const byAccount = new Map<string, Contact[]>();
  for (const contact of contacts) {
    byAccount.set(contact.accountId, [...(byAccount.get(contact.accountId) ?? []), contact]);
  }
  const lines = accounts.flatMap((account) => {
    const people = byAccount.get(account.id) ?? [];
    return people.length > 0
      ? people.map((contact) => line(account, contact))
      : [line(account, undefined)];
  });
  return [HEADER.join(","), ...lines].join("\r\n");
}

/** The contacts as CSV in the same columns, each with the data of its company. */
export function contactsToCsv(contacts: readonly Contact[], accounts: readonly Account[]): string {
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const lines = contacts.map((contact) => line(byId.get(contact.accountId), contact));
  return [HEADER.join(","), ...lines].join("\r\n");
}

/** Hands the text to the browser as a file download. */
export function downloadCsv(filename: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
