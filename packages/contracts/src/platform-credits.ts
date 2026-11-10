/**
 * Platform credits: what the product's own services cost a workspace (data lookups), apart from AI usage. A
 * workspace gets a monthly allowance that resets, and may hold top-ups that do not expire. A spend draws on the
 * month first and then on top-ups. One credit is worth R$ 0,10; the monthly allowance (~R$ 30) is sized to the
 * real cost budget per workspace. Monitoring (`signal.source`) is free so routines do not burn the allowance;
 * paid prices cover enrichment and discovery. Change a price here and nowhere else.
 */
export const PLATFORM_ACTION_CREDITS = {
  "enrich.person": 2,
  "enrich.company": 2,
  "enrich.email": 3,
  /** One person found for an account's buying committee: the search, then their e-mail and phone. */
  "enrich.committee_member": 4,
  /** One source a signal collector checks for one account (a news search, a job board, an ad library). */
  "signal.source": 0,
  /** One run of a discovery round: the search and the companies it keeps, up to the round's cap. */
  "discovery.search": 3,
  /** One hidden-customer test: the message, the wait for the answer and its scoring. */
  "signal.probe": 3,
} as const;
export type PlatformAction = keyof typeof PLATFORM_ACTION_CREDITS;

/** What every workspace gets each month unless its own allowance says otherwise. */
export const PLATFORM_MONTHLY_ALLOWANCE = 300;

/**
 * The credit month is the calendar month in this zone, so it turns at midnight in Brasília for everyone and every
 * instance agrees on when it resets. Change the zone here and nowhere else.
 */
export const PLATFORM_CREDIT_TIME_ZONE = "America/Sao_Paulo";

const zoneParts = new Intl.DateTimeFormat("en-US", {
  timeZone: PLATFORM_CREDIT_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

function localParts(instant: Date): { year: number; month: number; day: number } & {
  clockMs: number;
} {
  const parts = Object.fromEntries(
    zoneParts.formatToParts(instant).map((part) => [part.type, Number(part.value)]),
  ) as Record<string, number>;
  return {
    year: parts.year!,
    month: parts.month! - 1,
    day: parts.day!,
    // The wall clock as if it were UTC, to compare with the instant and find the zone's offset.
    clockMs: Date.UTC(
      parts.year!,
      parts.month! - 1,
      parts.day!,
      parts.hour!,
      parts.minute!,
      parts.second!,
    ),
  };
}

/** How far the zone's wall clock is ahead of UTC at that instant, in milliseconds. */
function offsetAt(instant: Date): number {
  return localParts(instant).clockMs - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The instant the first of that month begins in the zone, with the zone's own rules for that date. */
function midnightOfFirst(year: number, monthIndex: number): Date {
  const wall = Date.UTC(year, monthIndex, 1);
  // The offset depends on the instant, which depends on the offset: two rounds settle it, even across a change.
  let instant = new Date(wall - offsetAt(new Date(wall)));
  instant = new Date(wall - offsetAt(instant));
  return instant;
}

export function monthStart(now: Date): Date {
  const { year, month } = localParts(now);
  return midnightOfFirst(year, month);
}

export function nextMonthStart(now: Date): Date {
  const { year, month } = localParts(now);
  return midnightOfFirst(month === 11 ? year + 1 : year, (month + 1) % 12);
}

/** The sums the balance is made of, taken from the credit journal. */
export type PlatformCreditSums = {
  /** Top-ups ever granted. */
  grants: number;
  /** Ever drawn from top-ups by spends, and ever returned to them by refunds. */
  topupSpent: number;
  topupRefunded: number;
  /** This month's spends and refunds, and the part of each that sat on top-ups. */
  monthSpent: number;
  monthSpentFromTopup: number;
  monthRefunded: number;
  monthRefundedToTopup: number;
};

export type PlatformCreditBalance = { monthlyRemaining: number; topup: number; total: number };

export function platformCreditBalance(
  sums: PlatformCreditSums,
  monthlyAllowance: number,
): PlatformCreditBalance {
  const monthlyUsed =
    sums.monthSpent - sums.monthSpentFromTopup - (sums.monthRefunded - sums.monthRefundedToTopup);
  // Never above the allowance: a refund can only give back what a spend of this month took.
  const monthlyRemaining = Math.min(monthlyAllowance, Math.max(0, monthlyAllowance - monthlyUsed));
  const topup = Math.max(0, sums.grants - sums.topupSpent + sums.topupRefunded);
  return { monthlyRemaining, topup, total: monthlyRemaining + topup };
}

/** Where a spend would come from, or null when the balance cannot cover it. */
export function planPlatformSpend(
  balance: PlatformCreditBalance,
  credits: number,
): { fromMonthly: number; fromTopup: number } | null {
  if (credits > balance.total) return null;
  const fromMonthly = Math.min(credits, balance.monthlyRemaining);
  return { fromMonthly, fromTopup: credits - fromMonthly };
}
