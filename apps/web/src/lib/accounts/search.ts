import type { Account } from "@althius/contracts";

function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Matches the company name or domain, ignoring accents and case; a blank query keeps everything. */
export function searchAccounts(accounts: Account[], query: string): Account[] {
  const needle = fold(query);
  if (!needle) return accounts;
  return accounts.filter(
    (account) => fold(account.name).includes(needle) || fold(account.domain ?? "").includes(needle),
  );
}
