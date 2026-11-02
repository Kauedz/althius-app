import { useQuery } from "@tanstack/react-query";
import type { Detection } from "../../pages/signals/signal-shelves";
import { latestDetections } from "../../pages/signals/signal-shelves";
import { useSpaceQueries } from "../query";

/** How often the numbers look again: a bot may record a signal or start a sequence while the page is open. */
const REFRESH_MS = 30_000;

/** How many companies the page shows as the latest detected. */
const LATEST_LIMIT = 4;

/** What the signals page counts besides the monitors: the latest detections, the hot accounts and the sequences running. */
export function useSignalOverview(): {
  detections: Detection[];
  hotAccounts: number;
  activeSequences: number;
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
  return {
    detections: latestDetections(list, LATEST_LIMIT),
    hotAccounts: list.filter((account) => account.hotSignals > 0).length,
    activeSequences: sequences.data?.length ?? 0,
  };
}
