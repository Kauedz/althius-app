export type BrazilHoliday = {
  name: string;
  /** A national holiday, or a day off that many workplaces keep but that is only optional by law. */
  kind: "holiday" | "optional";
};

/** Easter Sunday of a year (the Gregorian computus), as a UTC date. */
function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

const iso = (date: Date) => date.toISOString().slice(0, 10);
const shifted = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);

const FIXED: [string, string][] = [
  ["01-01", "Confraternização Universal"],
  ["04-21", "Tiradentes"],
  ["05-01", "Dia do Trabalho"],
  ["09-07", "Independência do Brasil"],
  ["10-12", "Nossa Senhora Aparecida"],
  ["11-02", "Finados"],
  ["11-15", "Proclamação da República"],
  ["11-20", "Dia da Consciência Negra"],
  ["12-25", "Natal"],
];

/**
 * The national holidays of a year, and the optional days off around them, by date ("YYYY-MM-DD"). State and city
 * holidays are not here: they depend on where the person being written to works.
 */
export function brazilHolidays(year: number): Map<string, BrazilHoliday> {
  const days = new Map<string, BrazilHoliday>();
  for (const [monthDay, name] of FIXED) days.set(`${year}-${monthDay}`, { name, kind: "holiday" });
  const sunday = easter(year);
  days.set(iso(shifted(sunday, -2)), { name: "Sexta-feira Santa", kind: "holiday" });
  days.set(iso(shifted(sunday, -48)), { name: "Carnaval", kind: "optional" });
  days.set(iso(shifted(sunday, -47)), { name: "Carnaval", kind: "optional" });
  days.set(iso(shifted(sunday, 60)), { name: "Corpus Christi", kind: "optional" });
  return days;
}

const cache = new Map<number, Map<string, BrazilHoliday>>();

/** The holiday on a date ("YYYY-MM-DD"), or null on an ordinary day. */
export function brazilHolidayOn(day: string): BrazilHoliday | null {
  const year = Number(day.slice(0, 4));
  if (!Number.isInteger(year)) return null;
  let days = cache.get(year);
  if (!days) {
    days = brazilHolidays(year);
    cache.set(year, days);
  }
  return days.get(day) ?? null;
}
