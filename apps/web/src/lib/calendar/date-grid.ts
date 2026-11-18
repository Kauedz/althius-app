export const DAY_MS = 86_400_000;

/** Calendar days are `YYYY-MM-DD` keys; arithmetic runs in UTC so time zones never shift a day. */
export function keyToMs(key: string): number {
  const [year = 0, month = 1, day = 1] = key.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

export function msToKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(key: string, days: number): string {
  return msToKey(keyToMs(key) + days * DAY_MS);
}

/** Returns the Monday (`YYYY-MM-DD`) of the ISO week containing `key`. */
export function mondayOf(key: string): string {
  const ms = keyToMs(key);
  return msToKey(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY_MS);
}

/** Returns the 7 `YYYY-MM-DD` keys starting at `monday`. */
export function weekOf(monday: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

export type MonthCell = {
  key: string;
  day: number;
  inMonth: boolean;
};

/**
 * Returns the 42-cell (`6 x 7`, Monday–Sunday) grid covering the given UTC year and 1-based month.
 */
export function monthGridCells(year: number, month: number): MonthCell[] {
  const firstKey = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`;
  const startKey = mondayOf(firstKey);
  return Array.from({ length: 42 }, (_, index) => {
    const key = addDays(startKey, index);
    const cellMonth = Number(key.slice(5, 7));
    const cellDay = Number(key.slice(8, 10));
    return {
      key,
      day: cellDay,
      inMonth: cellMonth === month && Number(key.slice(0, 4)) === year,
    };
  });
}

export function formatMonthKey(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

export function parseMonthKey(value: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(value.trim());
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month >= 1 && month <= 12) return { year, month };
  }
  const now = new Date();
  return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const { year, month } = parseMonthKey(monthKey);
  const target = new Date(Date.UTC(year, month - 1 + delta, 1));
  return formatMonthKey(target.getUTCFullYear(), target.getUTCMonth() + 1);
}

export function isoToLocalDateTimeInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function localDateTimeInputToIso(localValue: string): string | null {
  const trimmed = localValue.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
