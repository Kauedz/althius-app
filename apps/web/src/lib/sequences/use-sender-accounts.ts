import type {
  MatrixLoginState,
  SenderAccount,
  SequenceChannel,
  UnipileCredentialsInput,
  UnipileSetupState,
} from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";
import { connectMailbox, disconnectMailbox } from "./mailbox";

/** While an account waits for Unipile, how often to look: the person is usually back from its page within seconds. */
const WAITING_REFRESH_MS = 5_000;

/**
 * The person's sender accounts and the deployment's Unipile setup. Connecting leaves for Unipile's own page and
 * comes back to this one; while an account is still waiting, each look also asks the server to reconcile it.
 */
export function useSenderAccounts(): {
  accounts: SenderAccount[];
  setup: UnipileSetupState | undefined;
  /** The channels connected through a bridge: scanning a code, after accepting the risk. */
  bridged: SequenceChannel[];
  bridge: {
    start(channel: SequenceChannel): Promise<MatrixLoginState>;
    submit(
      channel: SequenceChannel,
      loginId: string,
      stepId: string,
      values: Record<string, string>,
    ): Promise<MatrixLoginState>;
    wait(channel: SequenceChannel, loginId: string, stepId: string): Promise<MatrixLoginState>;
    cancel(channel: SequenceChannel, loginId: string): Promise<void>;
  };
  /** Reads the accounts again, after a login through a bridge finished. */
  reload(): Promise<void>;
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
  const bridged = useQuery(queries.senderAccounts.bridged.queryOptions());
  // One object for the life of the screen, so a login in progress is not restarted by a new render.
  const bridge = useMemo(
    () => ({
      start: (channel: SequenceChannel) =>
        rpc.senderAccounts.matrixStart({ channel, acceptedRisk: true as const }),
      submit: (
        channel: SequenceChannel,
        loginId: string,
        stepId: string,
        values: Record<string, string>,
      ) => rpc.senderAccounts.matrixSubmit({ channel, loginId, stepId, values }),
      wait: (channel: SequenceChannel, loginId: string, stepId: string) =>
        rpc.senderAccounts.matrixWait({ channel, loginId, stepId }),
      cancel: async (channel: SequenceChannel, loginId: string) => {
        await rpc.senderAccounts.matrixCancel({ channel, loginId });
      },
    }),
    [],
  );
  return {
    accounts: accounts.data ?? [],
    setup: setup.data,
    bridged: bridged.data ?? [],
    bridge,
    async reload() {
      await queryClient.invalidateQueries({ queryKey: accountsKey });
    },
    async connect(channel, reconnect) {
      if (channel === "email") {
        // E-mail is the person's Gmail through Composio, the same connection as in Connect apps.
        await connectMailbox(
          {
            begin: (input) => rpc.connections.begin(input),
            complete: (input) => rpc.connections.complete(input),
            list: () => rpc.connections.list(),
            revoke: (input) => rpc.connections.revoke(input),
            openUrl: (url) =>
              window.open(url, "althius-mailbox-connect", "popup,width=560,height=720"),
          },
          new AbortController().signal,
        );
        await queryClient.invalidateQueries({ queryKey: accountsKey });
        return;
      }
      const { url } = await rpc.senderAccounts.connect({ channel, reconnect });
      window.location.assign(url);
    },
    async disconnect(channel) {
      if (channel === "email") {
        await disconnectMailbox({
          list: () => rpc.connections.list(),
          revoke: (input) => rpc.connections.revoke(input),
        });
      }
      // Also clears an e-mail account connected the old way, when there is one.
      await rpc.senderAccounts.disconnect({ channel });
      await queryClient.invalidateQueries({ queryKey: accountsKey });
    },
    async saveCredentials(input) {
      await rpc.unipileSetup.save(input);
      await queryClient.invalidateQueries({ queryKey: queries.unipileSetup.get.key() });
    },
  };
}
