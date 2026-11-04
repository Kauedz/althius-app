/**
 * Platform credits: what the product's own services cost a workspace (data lookups), apart from AI usage. A
 * workspace gets a monthly allowance that resets, and may hold top-ups that do not expire. A spend draws on the
 * month first and then on top-ups. One credit is worth R$ 0,10; each price below is the typical cost of the
 * lookup plus the margin, rounded up to whole credits. Change a price here and nowhere else.
 */
export const PLATFORM_ACTION_CREDITS = {
  "enrich.person": 3,
  "enrich.company": 3,
  "enrich.email": 6,
} as const;
export type PlatformAction = keyof typeof PLATFORM_ACTION_CREDITS;

/** What every workspace gets each month unless its own allowance says otherwise. */
export const PLATFORM_MONTHLY_ALLOWANCE = 100;

/** The credit month is the calendar month in UTC, so every instance agrees on when it resets. */
export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function nextMonthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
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
  const monthlyRemaining = Math.max(0, monthlyAllowance - monthlyUsed);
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
