import type { CreditLedgerItem } from "@althius/contracts";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { useSpaceQueries } from "./query";

const LEDGER_PAGE_SIZE = 25;

export type CreditLedgerView = {
  items: CreditLedgerItem[];
  nextCursor: string | null;
  isLoading: boolean;
  isError: boolean;
  isFetchingNextPage: boolean;
  loadMore: () => void;
};

/** The workspace journal is fetched when the Usage section opens; pages are appended, never replaced. */
export function useCreditLedger(enabled: boolean): CreditLedgerView {
  const queries = useSpaceQueries();
  const listing = useInfiniteQuery({
    ...queries.usage.creditLedger.infiniteOptions({
      input: (cursor: string | undefined) => ({
        ...(cursor ? { cursor } : {}),
        limit: LEDGER_PAGE_SIZE,
      }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
    enabled,
  });
  const items = listing.data?.pages.flatMap((page) => page.items) ?? [];
  const nextCursor = listing.data?.pages.at(-1)?.nextCursor ?? null;
  const loadMore = useCallback(() => {
    if (nextCursor && !listing.isFetchingNextPage) void listing.fetchNextPage();
  }, [nextCursor, listing.isFetchingNextPage, listing.fetchNextPage]);
  return {
    items,
    nextCursor,
    isLoading: listing.isLoading,
    isError: listing.isError,
    isFetchingNextPage: listing.isFetchingNextPage,
    loadMore,
  };
}
