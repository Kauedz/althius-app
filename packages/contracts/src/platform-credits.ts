/**
 * Platform credits: what the product's own services cost a workspace (data lookups), apart from AI usage. A
 * workspace gets a monthly allowance that resets, and may hold top-ups that do not expire. A spend draws on the
 * month first and then on top-ups. One credit stands for R$ 0,10 of what the data services cost the product, and
 * the monthly allowance is the real cost budget per workspace (see `provider-budget`). Monitoring (`signal.source`) is free so routines do not burn the allowance;
 * paid prices cover enrichment and discovery. Change a price here and nowhere else.
 */
/** What one person of a buying committee costs, by what was found about them. Only what is found is charged. */
export const COMMITTEE_MEMBER_CREDITS = { profile: 5, email: 2, phone: 2 } as const;

/** The most one person can cost: their profile, their e-mail and their phone. */
export const COMMITTEE_MEMBER_MAX_CREDITS =
  COMMITTEE_MEMBER_CREDITS.profile +
  COMMITTEE_MEMBER_CREDITS.email +
  COMMITTEE_MEMBER_CREDITS.phone;

export const PLATFORM_ACTION_CREDITS = {
  "enrich.person": 2,
  "enrich.company": 2,
  "enrich.email": 3,
  /**
   * The ceiling for one person found for an account's buying committee; actual charges come from
   * `committeeMemberCredits` based on what was found.
   */
  "enrich.committee_member": COMMITTEE_MEMBER_MAX_CREDITS,
  /** One source a signal collector checks for one account (a news search, a job board, an ad library). */
  "signal.source": 0,
  /** One hidden-customer test: the message, the wait for the answer and its scoring. */
  "signal.probe": 3,
} as const;

/** Credits for one person given what was found: the profile always, the e-mail and the phone when found. */
export function committeeMemberCredits(found: { email?: boolean; phone?: boolean }): number {
  return (
    COMMITTEE_MEMBER_CREDITS.profile +
    (found.email ? COMMITTEE_MEMBER_CREDITS.email : 0) +
    (found.phone ? COMMITTEE_MEMBER_CREDITS.phone : 0)
  );
}

/** The most a search for this many people can cost, to show before it runs. */
export function committeeCreditsCeiling(people: number): number {
  return people * COMMITTEE_MEMBER_MAX_CREDITS;
}

export type PlatformAction = keyof typeof PLATFORM_ACTION_CREDITS;

/**
 * A lookup that costs this many credits or fewer asks for no cost card each time: one person, one company or one
 * e-mail looked up, and the checks of a signal. Anything dearer, such as a search of companies or of a committee, asks
 * first. The limit is stated here so that a price change that crosses it fails a test instead of spending quietly.
 */
export const SPEND_WITHOUT_CARD_MAX_CREDITS = 3;

/**
 * What one company found by a discovery search costs. A search is priced by what it delivers, so asking for 5 costs
 * less than asking for 10. The price per company is a product decision: change it here and nowhere else.
 */
export const DISCOVERY_CREDITS_PER_COMPANY = 1;

/**
 * What one company costs when the search asks something the Federal Revenue's imported data cannot answer for free: a
 * site, the head count of the company's group, its taxation beyond Simples, a map rating or reviews, or only words. A
 * paid source answers it (the Brazilian company data costs R$ 0,12 to R$ 0,24 a company delivered, the map R$ 0,11 to
 * R$ 0,22), which one credit (R$ 0,10) does not cover.
 */
export const DISCOVERY_CREDITS_PER_COMPANY_PAID = 2;

/**
 * What one company costs when the signal searched for is itself the paid thing: the service charges for each company
 * that has it, and for what proves it. A company with a fleet costs about R$ 3,90 to be listed (R$ 0,02 the company, R$ 0,05
 * its address, R$ 3,84 its fleet) and one with an online store about R$ 0,07 plus R$ 1,15 for each store it has (R$ 2,37 with two), which is
 * why these are the dear ones. Keyed by the signal.
 */
export const DISCOVERY_SIGNAL_CREDITS_PER_COMPANY: Readonly<Record<string, number>> = {
  frota: 40,
  "loja-virtual": 25,
};

/** The parts of a search that decide whether a paid source answers it. */
export type DiscoveryPriceInput = {
  signal?: string | undefined;
  cnaes?: readonly string[] | undefined;
  segment?: string | undefined;
  query?: string | undefined;
  industry?: string | undefined;
  technology?: string | undefined;
  via?: string | undefined;
  country?: string | undefined;
  hasWebsite?: boolean | undefined;
  minRating?: number | undefined;
  minReviews?: number | undefined;
  employeesMin?: number | undefined;
  employeesMax?: number | undefined;
  taxRegimes?: readonly string[] | undefined;
};

/** Whether the search is answered by a source that charges the platform for each company. */
export function discoveryUsesPaidSource(criteria: DiscoveryPriceInput | undefined): boolean {
  if (!criteria || criteria.signal) return false;
  const describedOnly =
    Boolean(criteria.query || criteria.industry || criteria.technology) &&
    !criteria.cnaes?.length &&
    !criteria.segment &&
    criteria.via === undefined &&
    (criteria.country ?? "BR") === "BR";
  return Boolean(
    criteria.hasWebsite === true ||
      criteria.minRating !== undefined ||
      criteria.minReviews !== undefined ||
      criteria.employeesMin !== undefined ||
      criteria.employeesMax !== undefined ||
      criteria.taxRegimes?.some((regime) => regime !== "simples") ||
      describedOnly,
  );
}

/** What one company of this search costs, in credits. A search with no criteria is the free kind. */
export function discoveryCreditsPerCompany(criteria?: DiscoveryPriceInput): number {
  const bySignal = criteria?.signal
    ? DISCOVERY_SIGNAL_CREDITS_PER_COMPANY[criteria.signal]
    : undefined;
  if (bySignal !== undefined) return bySignal;
  return discoveryUsesPaidSource(criteria)
    ? DISCOVERY_CREDITS_PER_COMPANY_PAID
    : DISCOVERY_CREDITS_PER_COMPANY;
}

/**
 * The credits of a discovery search. `estimate` is what is shown before it starts and held while it runs (the
 * companies asked for); `charge` is what the companies actually delivered cost; `refund` is the rest, given back.
 * Without `delivered` nothing has been delivered yet, so the whole estimate is still held.
 */
export function discoveryCredits(input: {
  requested: number;
  delivered?: number;
  /** What the search asks, which decides the price of each company. */
  criteria?: DiscoveryPriceInput | undefined;
  /** The price of each company, when it is already known (a hold made before). It wins over the criteria. */
  perCompany?: number | undefined;
}): {
  estimate: number;
  charge: number;
  refund: number;
} {
  const whole = (value: number) => Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  const requested = whole(input.requested);
  const delivered = Math.min(requested, whole(input.delivered ?? requested));
  const price = input.perCompany ?? discoveryCreditsPerCompany(input.criteria);
  const estimate = requested * price;
  const charge = delivered * price;
  return { estimate, charge, refund: estimate - charge };
}

/** What one credit stands for, in reais of real cost paid to the data services. */
export const PLATFORM_CREDIT_VALUE_BRL = 0.1;

/**
 * The credits that cover a cost in reais, rounded up to a whole credit, so a check never costs the product more than it
 * charges. A fraction left by the division (0,3 / 0,1 is a hair over 3) is dropped before rounding up.
 */
export function creditsForCostBrl(reais: number): number {
  if (!Number.isFinite(reais) || reais <= 0) return 0;
  return Math.ceil(Math.round((reais / PLATFORM_CREDIT_VALUE_BRL) * 1_000_000) / 1_000_000);
}

/**
 * The company's own phones, looked up by its CNPJ at a person's request: the service charges R$ 0,74 for each phone it
 * returns, so each costs this many credits, found or not: only the phones found are charged. At most this many in one lookup.
 */
export const COMPANY_PHONE_COST_BRL = 0.74;
export const COMPANY_PHONE_CREDITS = creditsForCostBrl(COMPANY_PHONE_COST_BRL);
export const COMPANY_PHONES_MAX = 3;

/** What every workspace gets each month unless its own allowance says otherwise. */
export const PLATFORM_MONTHLY_ALLOWANCE = 1000;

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
