import type {
  SenderAccount,
  SequenceChannel,
  UnipileCredentialsInput,
  UnipileSetupState,
} from "@rakazo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";

/** While an account waits for Unipile, how often to look: the person is usually back from its page within seconds. */
const WAITING_REFRESH_MS = 5_000;

/**
 * The person's sender accounts and the deployment's Unipile setup. Connecting leaves for Unipile's own page and
 * comes back to this one; while an account is still waiting, each look also asks the server to reconcile it.
 */
export function useSenderAccounts(): {
  accounts: SenderAccount[];
  setup: UnipileSetupState | undefined;
  connect(channel: SequenceChannel, reconnect: boolean): Promise<void>;
  disconnect(channel: SequenceChannel): Promise<void>;
  saveCredentials(input: UnipileCredentialsInput): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const accountsKey = queries.senderAccounts.list.key();
  const { queryKey } = queries.senderAccounts.list.queryOptions();
  const isWaiting = (list: SenderAccount[] | undefined) =>
    list?.some((account) => account.status === "pending") ?? false;
  const accounts = useQuery<SenderAccount[]>({
    queryKey,
    queryFn: () =>
      isWaiting(queryClient.getQueryData<SenderAccount[]>(queryKey))
        ? rpc.senderAccounts.refresh()
        : rpc.senderAccounts.list(),
    refetchInterval: (query) => (isWaiting(query.state.data) ? WAITING_REFRESH_MS : false),
  });
  const setup = useQuery(queries.unipileSetup.get.queryOptions());
  return {
    accounts: accounts.data ?? [],
    setup: setup.data,
    async connect(channel, reconnect) {
      const { url } = await rpc.senderAccounts.connect({ channel, reconnect });
      window.location.assign(url);
    },
    async disconnect(channel) {
      await rpc.senderAccounts.disconnect({ channel });
      await queryClient.invalidateQueries({ queryKey: accountsKey });
    },
    async saveCredentials(input) {
      await rpc.unipileSetup.save(input);
      await queryClient.invalidateQueries({ queryKey: queries.unipileSetup.get.key() });
    },
  };
}
