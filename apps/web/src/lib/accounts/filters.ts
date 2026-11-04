import type { Account, Fit } from "@althius/contracts";
import { FitSchema } from "@althius/contracts";

export type Presence = "with" | "without";

export interface AccountFilters {
  fit: Fit[];
  segments: string[];
  signal?: Presence;
  contacts?: Presence;
}

export type AccountOrder = "priority" | "last-signal" | "contacts";

export const NO_FILTERS: AccountFilters = { fit: [], segments: [] };
export const DEFAULT_ORDER: AccountOrder = "priority";
const ORDERS: readonly AccountOrder[] = ["priority", "last-signal", "contacts"];

function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

const byName = (a: Account, b: Account) => fold(a.name).localeCompare(fold(b.name));

function presence(has: boolean, wanted: Presence | undefined): boolean {
  return wanted === undefined || (wanted === "with") === has;
}

/** Groups combine with AND; inside the fit and segment groups, the chosen values combine with OR. */
export function filterAccounts(accounts: Account[], filters: AccountFilters): Account[] {
  return accounts.filter(
    (account) =>
      (filters.fit.length === 0 || (account.fit !== null && filters.fit.includes(account.fit))) &&
      (filters.segments.length === 0 ||
        (account.segment !== null && filters.segments.includes(account.segment))) &&
      presence(account.hotSignals > 0, filters.signal) &&
      presence(account.contactCount > 0, filters.contacts),
  );
}

const FIT_RANK: Record<Fit, number> = { fit: 0, not_fit: 1 };

function priority(a: Account, b: Account): number {
  const hot = Number(a.hotSignals === 0) - Number(b.hotSignals === 0);
  if (hot !== 0) return hot;
  const fit = (a.fit === null ? 2 : FIT_RANK[a.fit]) - (b.fit === null ? 2 : FIT_RANK[b.fit]);
  return fit !== 0 ? fit : byName(a, b);
}

function lastSignal(a: Account, b: Account): number {
  if (a.lastSignal && b.lastSignal) {
    const newest = b.lastSignal.firedAt.localeCompare(a.lastSignal.firedAt);
    return newest !== 0 ? newest : byName(a, b);
  }
  if (a.lastSignal || b.lastSignal) return a.lastSignal ? -1 : 1;
  return byName(a, b);
}

/** Hot accounts first, then fit, not fit and not evaluated; ties by name. Returns a new list. */
export function sortAccounts(accounts: Account[], order: AccountOrder): Account[] {
  const compare =
    order === "last-signal"
      ? lastSignal
      : order === "contacts"
        ? (a: Account, b: Account) => b.contactCount - a.contactCount || byName(a, b)
        : priority;
  return [...accounts].sort(compare);
}

export function segmentsOf(accounts: Account[]): string[] {
  const segments = new Set<string>();
  for (const account of accounts) if (account.segment) segments.add(account.segment);
  return [...segments].sort((a, b) => fold(a).localeCompare(fold(b)));
}

function presenceParam(value: string | null): Presence | undefined {
  return value === "with" || value === "without" ? value : undefined;
}

/** Filters and order live in the address, so a link or the back button restores them. */
export function readFilters(params: URLSearchParams): {
  filters: AccountFilters;
  order: AccountOrder;
} {
  const signal = presenceParam(params.get("signal"));
  const contacts = presenceParam(params.get("contacts"));
  const order = params.get("order");
  return {
    filters: {
      fit: params.getAll("fit").flatMap((value) => {
        const parsed = FitSchema.safeParse(value);
        return parsed.success ? [parsed.data] : [];
      }),
      segments: params.getAll("segment"),
      ...(signal ? { signal } : {}),
      ...(contacts ? { contacts } : {}),
    },
    order: ORDERS.includes(order as AccountOrder) ? (order as AccountOrder) : DEFAULT_ORDER,
  };
}

export function writeFilters(
  params: URLSearchParams,
  filters: AccountFilters,
  order: AccountOrder,
): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of ["fit", "segment", "signal", "contacts", "order"]) next.delete(key);
  for (const fit of filters.fit) next.append("fit", fit);
  for (const segment of filters.segments) next.append("segment", segment);
  if (filters.signal) next.set("signal", filters.signal);
  if (filters.contacts) next.set("contacts", filters.contacts);
  if (order !== DEFAULT_ORDER) next.set("order", order);
  return next;
}
