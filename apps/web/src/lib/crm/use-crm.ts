import type {
  CheckAccountCrmResult,
  CrmDestination,
  ImportFromCrmResult,
  SendToCrmResult,
} from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { clearActivationChecklistCache } from "../../pages/shell/activation-checklist";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";

export interface CrmData {
  /** The CRMs connected right now that accounts can be sent to. */
  destinations: CrmDestination[];
  loading: boolean;
  send(connectionId: string, accountIds: string[]): Promise<SendToCrmResult>;
  /** Asks the connected CRMs whether the account's company is in one, and ties it when it is. */
  check(accountId: string): Promise<CheckAccountCrmResult>;
  /** The company a CRM offered is the account's. */
  confirm(accountId: string, provider: string, externalId: string): Promise<CheckAccountCrmResult>;
  /** Reads a batch of the CRM's companies: with `dryRun` only to count them. */
  importFrom(
    connectionId: string,
    options: { cursor?: string | undefined; dryRun: boolean; includeUnmatched?: boolean },
  ): Promise<ImportFromCrmResult>;
}

type Queries = ReturnType<typeof useSpaceQueries>;

/** What changed about an account's CRM shows on its page, its list and its notes. */
async function refreshAccount(queryClient: ReturnType<typeof useQueryClient>, queries: Queries) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: queries.accounts.get.key() }),
    queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() }),
    queryClient.invalidateQueries({ queryKey: queries.notes.list.key() }),
  ]);
}

/** The CRMs the workspace connected in Composio, sending accounts to one, and asking it about them. */
export function useCrm(): CrmData {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const destinations = useQuery(queries.crm.destinations.queryOptions());
  return {
    destinations: destinations.data ?? [],
    loading: destinations.isPending,
    async send(connectionId, accountIds) {
      const result = await rpc.crm.send({ connectionId, accountIds });
      await queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() });
      return result;
    },
    async check(accountId) {
      const result = await rpc.crm.check({ accountId });
      await refreshAccount(queryClient, queries);
      return result;
    },
    async confirm(accountId, provider, externalId) {
      const result = await rpc.crm.confirm({ accountId, provider, externalId });
      await refreshAccount(queryClient, queries);
      return result;
    },
    async importFrom(connectionId, { cursor, dryRun, includeUnmatched }) {
      const result = await rpc.crm.import({
        connectionId,
        dryRun,
        ...(cursor ? { cursor } : {}),
        ...(includeUnmatched !== undefined ? { includeUnmatched } : {}),
      });
      if (!dryRun) {
        clearActivationChecklistCache();
        await queryClient.invalidateQueries({ queryKey: queries.accounts.list.key() });
      }
      return result;
    },
  };
}
