/**
 * Filters by column, as a spreadsheet does: each column keeps the values the person ticked, and a row stays when, in
 * every filtered column, one of its values is ticked. A column with nothing ticked off has no filter.
 */
export type ColumnFilters = Record<string, ReadonlySet<string>>;

/** The value a row with nothing in the column has, so the filter can pick those rows too. */
export const BLANK = "";

/** What a column holds for a row: one value, or several (a contact with an e-mail and a phone has two channels). */
export type ColumnValues<T> = (row: T) => string | readonly string[];

function valuesOf<T>(accessor: ColumnValues<T>, row: T): string[] {
  const found = accessor(row);
  const list = (typeof found === "string" ? [found] : [...found]).map((value) => value.trim());
  return list.length > 0 && list.some((value) => value !== BLANK)
    ? list.filter((value) => value !== BLANK)
    : [BLANK];
}

/** The values a column holds, for the list a person ticks from, in alphabetical order with the blank last. */
export function distinctValues<T>(rows: readonly T[], accessor: ColumnValues<T>): string[] {
  const found = new Set<string>();
  for (const row of rows) for (const value of valuesOf(accessor, row)) found.add(value);
  return [...found].sort((a, b) => {
    if (a === BLANK) return 1;
    if (b === BLANK) return -1;
    return a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
  });
}

/** The rows that pass every column filter. */
export function filterByColumns<T>(
  rows: readonly T[],
  filters: ColumnFilters,
  accessors: Record<string, ColumnValues<T>>,
): T[] {
  const active = Object.entries(filters).filter(([column]) => accessors[column]);
  if (active.length === 0) return [...rows];
  return rows.filter((row) =>
    active.every(([column, ticked]) =>
      valuesOf(accessors[column] as ColumnValues<T>, row).some((value) => ticked.has(value)),
    ),
  );
}

/** The filters with one column changed; `null` takes its filter away. */
export function withColumnFilter(
  filters: ColumnFilters,
  column: string,
  ticked: ReadonlySet<string> | null,
): ColumnFilters {
  const { [column]: _removed, ...rest } = filters;
  return ticked === null ? rest : { ...rest, [column]: ticked };
}

/** How many columns are being filtered. */
export const filteredColumns = (filters: ColumnFilters): number => Object.keys(filters).length;
