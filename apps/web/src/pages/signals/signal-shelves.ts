import type { Account } from "@althius/contracts";
import type { SignalType } from "@althius/core/signal-catalog";
import { SIGNAL_NICHES } from "@althius/core/signal-catalog";

/** The ISO 8601 week, counted from Monday, with the year it belongs to. */
export function isoWeek(date: Date): { year: number; week: number } {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const dayOfYear = (day.getTime() - yearStart) / 86_400_000 + 1;
  return { year: day.getUTCFullYear(), week: Math.ceil(dayOfYear / 7) };
}

/** The signal featured this week: one the workspace does not monitor yet, the same all week and another the next. */
export function signalOfTheWeek(
  types: readonly SignalType[],
  monitoredNames: ReadonlySet<string>,
  date: Date,
): SignalType | undefined {
  const candidates = types.filter((type) => !monitoredNames.has(type.name));
  if (candidates.length === 0) return undefined;
  const { year, week } = isoWeek(date);
  return candidates[(year * 53 + week) % candidates.length];
}

/** Without a niche, what fits every niche; with one, what lists it (that includes what fits every niche). */
export function forYourNiche(types: readonly SignalType[], nicheId: string): SignalType[] {
  return types.filter((type) =>
    nicheId ? type.nicheIds.includes(nicheId) : type.nicheIds.length === SIGNAL_NICHES.length,
  );
}

/** The signals that have active monitors, the ones with the most first. */
export function mostActive(
  types: readonly SignalType[],
  monitors: readonly { name: string; active: boolean }[],
): SignalType[] {
  const counts = new Map<string, number>();
  for (const monitor of monitors) {
    if (monitor.active) counts.set(monitor.name, (counts.get(monitor.name) ?? 0) + 1);
  }
  return types
    .filter((type) => (counts.get(type.name) ?? 0) > 0)
    .sort((a, b) => (counts.get(b.name) ?? 0) - (counts.get(a.name) ?? 0));
}

export interface Detection {
  accountId: string;
  name: string;
  domain: string | null;
  phrase: string;
  firedAt: string;
}

/** The accounts whose newest signal is the most recent, newest first. */
export function latestDetections(
  accounts: readonly Pick<Account, "id" | "name" | "domain" | "lastSignal">[],
  limit: number,
): Detection[] {
  return accounts
    .flatMap((account) =>
      account.lastSignal
        ? [
            {
              accountId: account.id,
              name: account.name,
              domain: account.domain,
              phrase: account.lastSignal.phrase,
              firedAt: account.lastSignal.firedAt,
            },
          ]
        : [],
    )
    .sort((a, b) => Date.parse(b.firedAt) - Date.parse(a.firedAt))
    .slice(0, limit);
}
