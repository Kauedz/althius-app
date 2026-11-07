import type { CrmDestination, SendToCrmResult } from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";

export interface CrmData {
  /** The CRMs connected right now that accounts can be sent to. */
  destinations: CrmDestination[];
  loading: boolean;
  send(connectionId: string, accountIds: string[]): Promise<SendToCrmResult>;
}

/** The CRMs the workspace connected in Composio, and sending accounts to one of them. */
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
  };
}
