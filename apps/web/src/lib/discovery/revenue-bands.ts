import type { CompanySize } from "@althius/contracts";
import type { Choice } from "./filters";

/**
 * The sizes in the order of the revenue they stand for. The Federal Revenue tells a company's size, not its revenue, so
 * a range of revenue is only an estimate: it stands for the sizes between its two ends.
 */
export const SIZE_ORDER: readonly CompanySize[] = ["mei", "me", "epp", "demais"];

/**
 * The two ends of the revenue slider, as places between the sizes: 0 is before the first (MEI), 4 is after the last
 * (the rest). A range [1, 3] holds the sizes between the first and the third place: micro and small.
 */
export type SizeRange = readonly [number, number];
export const WHOLE_RANGE: SizeRange = [0, SIZE_ORDER.length];

/** The yearly revenue that ends each size, in reais: where one size stops and the next starts. */
export interface RevenueCeilings {
  mei: number;
  me: number;
  epp: number;
}

/**
 * The ceilings in force in a year. Micro (R$ 360 thousand) and small (R$ 4.8 million) are those of Complementary Law
 * 123/2006 and did not change. The MEI's was R$ 81 thousand until 2026; Complementary Law 238/2026, sanctioned on
 * 21 October 2026, raises it in steps (R$ 110 thousand in 2027, R$ 140 thousand from 2028).
 */
export function revenueCeilings(year: number = new Date().getFullYear()): RevenueCeilings {
  const mei = year >= 2028 ? 140_000 : year === 2027 ? 110_000 : 81_000;
  return { mei, me: 360_000, epp: 4_800_000 };
}

/** The ceilings at each place of the slider, from the first to the last; the last has no ceiling. */
export function placeCeilings(ceilings: RevenueCeilings): (number | null)[] {
  return [0, ceilings.mei, ceilings.me, ceilings.epp, null];
}

/** The sizes a range holds. The whole range is no choice at all, so it holds none. */
export function sizesOfRange(range: SizeRange): CompanySize[] {
  const [from, to] = range;
  if (from <= 0 && to >= SIZE_ORDER.length) return [];
  return SIZE_ORDER.slice(from, to);
}

/** The range that holds the sizes chosen: the smallest run of sizes that has them all, or the whole range for none. */
export function rangeOfSizes(sizes: readonly CompanySize[]): SizeRange {
  const places = sizes.map((size) => SIZE_ORDER.indexOf(size)).filter((place) => place >= 0);
  if (places.length === 0) return WHOLE_RANGE;
  return [Math.min(...places), Math.max(...places) + 1];
}

/** Whether a range is exactly one size. */
const onlySize = (range: SizeRange, size: CompanySize) => {
  const place = SIZE_ORDER.indexOf(size);
  return range[0] === place && range[1] === place + 1;
};

/**
 * What the Simples Nacional can be, given the sizes: only micro and small companies may opt in (the ceiling is the
 * small company's), and an MEI always has. So "opted in" makes no sense for the rest alone, and "did not opt in" makes
 * none for the MEI alone.
 */
export function simplesAllowed(range: SizeRange): { yes: boolean; no: boolean } {
  return { yes: !onlySize(range, "demais"), no: !onlySize(range, "mei") };
}

const lastPlace = SIZE_ORDER.length;
const ME_PLACE = SIZE_ORDER.indexOf("me");
const DEMAIS_PLACE = SIZE_ORDER.indexOf("demais");

/**
 * The range with the Simples choice held to what is possible: opted in leaves the rest out, did not opt in leaves the
 * MEI out. A range that nothing is left of is moved to the nearest size that fits.
 */
export function fitRangeToSimples(range: SizeRange, simples: Choice): SizeRange {
  let [from, to] = range;
  if (simples === "yes") to = Math.min(to, DEMAIS_PLACE);
  if (simples === "no") from = Math.max(from, ME_PLACE);
  if (to <= from) {
    if (simples === "yes") from = Math.max(0, to - 1);
    else if (simples === "no") to = Math.min(lastPlace, from + 1);
  }
  return [from, to];
}

/**
 * Moving the slider: the range as dragged, the Simples choice it can still go with, and the range held to it. Dragging
 * onto sizes the choice rules out lets go of the choice only when nothing of the range is left for it.
 */
export function moveRange(next: SizeRange, simples: Choice): { range: SizeRange; simples: Choice } {
  const allowed = simplesAllowed(next);
  if ((simples === "yes" && !allowed.yes) || (simples === "no" && !allowed.no)) {
    return { range: next, simples: "" };
  }
  return { range: fitRangeToSimples(next, simples), simples };
}

/** The first and the last year the opening slider offers; the first stands for that year and every one before it. */
export const FIRST_OPENING_YEAR = 1970;

export type YearRange = readonly [number, number];

const yearOf = (date: string, fallback: number) => {
  const year = Number(date.slice(0, 4));
  return Number.isFinite(year) && year > 0 ? year : fallback;
};

/** The years an opening range shows: an open end sits at the end of the slider. */
export function yearsOf(
  openedFrom: string,
  openedTo: string,
  now: number = new Date().getFullYear(),
): YearRange {
  const from = openedFrom
    ? Math.max(FIRST_OPENING_YEAR, yearOf(openedFrom, FIRST_OPENING_YEAR))
    : FIRST_OPENING_YEAR;
  const to = openedTo ? Math.min(now, yearOf(openedTo, now)) : now;
  return [Math.min(from, to), to];
}

/** The dates a range of years asks for; an end left at the end of the slider asks for nothing. */
export function datesOfYears(
  range: YearRange,
  now: number = new Date().getFullYear(),
): { openedFrom: string; openedTo: string } {
  const [from, to] = range;
  return {
    openedFrom: from <= FIRST_OPENING_YEAR ? "" : `${from}-01-01`,
    openedTo: to >= now ? "" : `${to}-12-31`,
  };
}
