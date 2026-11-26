/** CNPJs that belong to job boards or appear as site-wide footer/template text. */
export const BOARD_TEMPLATE_CNPJS = new Set([
  // Observed on unrelated Catho job pages (NEO VIZZION, ECON MAIS DIGITAL, and others).
  "03753088000100",
]);

export function cnpjDigits(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const digits = value.replace(/\D/g, "");
  return digits.length === 14 ? digits : undefined;
}

export function formatCnpj(value: string): string | undefined {
  const digits = cnpjDigits(value);
  if (!digits) return undefined;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

export function isBoardTemplateCnpj(value: string | undefined): boolean {
  const digits = cnpjDigits(value);
  return Boolean(digits && BOARD_TEMPLATE_CNPJS.has(digits));
}

/** Drops a CNPJ seen on many unrelated hiring-company pages in the same run (board footer/template). */
export function stripRepeatedTemplateCnpjs<T extends { company: string; cnpj?: string }>(
  rows: T[],
  minDistinctNames = 2,
): T[] {
  const namesByCnpj = new Map<string, Set<string>>();
  for (const row of rows) {
    const digits = cnpjDigits(row.cnpj);
    if (!digits) continue;
    const names = namesByCnpj.get(digits) ?? new Set<string>();
    names.add(row.company.trim().toLowerCase());
    namesByCnpj.set(digits, names);
  }
  const banned = new Set<string>(BOARD_TEMPLATE_CNPJS);
  for (const [digits, names] of namesByCnpj) {
    if (names.size >= minDistinctNames) banned.add(digits);
  }
  return rows.map((row) => {
    const digits = cnpjDigits(row.cnpj);
    if (!digits || !banned.has(digits)) return row;
    const next = { ...row };
    delete next.cnpj;
    return next;
  });
}
