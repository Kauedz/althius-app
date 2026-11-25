import { useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";

/** How often the numbers look again: a bot may record a signal or start a sequence while the page is open. */
const REFRESH_MS = 30_000;

/** An active workspace account that a signal monitor routine can watch. */
export type MonitorTargetAccount = {
  id: string;
  name: string;
  domain: string | null;
};

/** What the signals page counts besides the monitors: the hot accounts, active accounts, and sequences running. */
export function useSignalOverview(): {
  hotAccounts: number;
  activeSequences: number;
  accounts: MonitorTargetAccount[];
} {
  const queries = useSpaceQueries();
  const accounts = useQuery({
    ...queries.accounts.list.queryOptions({ input: {} }),
    refetchInterval: REFRESH_MS,
  });
  const sequences = useQuery({
    ...queries.sequences.list.queryOptions({ input: { status: "active" } }),
    refetchInterval: REFRESH_MS,
  });
  const list = accounts.data ?? [];
  const activeAccounts = list
    .filter((account) => !account.archivedAt)
    .map((account) => ({ id: account.id, name: account.name, domain: account.domain ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    hotAccounts: list.filter((account) => account.hotSignals > 0).length,
    activeSequences: sequences.data?.length ?? 0,
    accounts: activeAccounts,
  };
}
