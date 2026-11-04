import type { Account } from "@althius/contracts";

const HEADER = ["Company", "Website", "Segment", "Fit", "Contacts", "Hot signals", "Last signal"];
const FORMULA_START = /^[=+\-@\t\r]/;

/** A spreadsheet runs a cell that starts like a formula, so such text gets an apostrophe in front. */
function cell(value: string | number | null): string {
  if (value === null) return "";
  const text = typeof value === "number" ? String(value) : value;
  const safe = typeof value === "string" && FORMULA_START.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** The accounts as CSV, header first, lines separated by CRLF. */
export function accountsToCsv(accounts: Account[]): string {
  const lines = accounts.map((account) =>
    [
      account.name,
      account.domain,
      account.segment,
      account.fit,
      account.contactCount,
      account.hotSignals,
      account.lastSignal?.phrase ?? null,
    ]
      .map(cell)
      .join(","),
  );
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
