import type { MatrixLoginState, SenderAccount, SequenceChannel } from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";
import type { MailboxProvider } from "./mailbox";
import { connectMailbox, disconnectMailbox } from "./mailbox";

/**
 * The person's sender accounts. E-mail connects through Gmail or Outlook (Composio); WhatsApp and LinkedIn through the Matrix
 * bridges after accepting the risk.
 */
export function useSenderAccounts({ enabled = true }: { enabled?: boolean } = {}): {
  accounts: SenderAccount[];
  /** The channels connected through a bridge: scanning a code, after accepting the risk. */
  bridged: SequenceChannel[];
  bridge: {
    start(
      channel: SequenceChannel,
      flow?: "qr" | "password" | "cookies",
    ): Promise<MatrixLoginState>;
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
  /** E-mail connects the mailbox the person picks: Gmail unless they say Outlook. */
  connect(channel: SequenceChannel, provider?: MailboxProvider): Promise<void>;
  disconnect(channel: SequenceChannel): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const accountsKey = queries.senderAccounts?.list
    ? queries.senderAccounts.list.key()
    : (["senderAccounts", "list"] as const);
  const queryKey = queries.senderAccounts?.list
    ? queries.senderAccounts.list.queryOptions().queryKey
    : accountsKey;
  const accounts = useQuery<SenderAccount[]>({
    queryKey,
    queryFn: () => rpc.senderAccounts.list(),
    enabled: enabled && typeof rpc.senderAccounts?.list === "function",
  });
  const bridged = useQuery<SequenceChannel[]>({
    ...(queries.senderAccounts?.bridged
      ? queries.senderAccounts.bridged.queryOptions()
      : {
          queryKey: ["senderAccounts", "bridged"] as const,
          queryFn: async () => [] as SequenceChannel[],
        }),
    enabled: enabled && typeof rpc.senderAccounts?.bridged === "function",
  });
  // One object for the life of the screen, so a login in progress is not restarted by a new render.
  const bridge = useMemo(
    () => ({
      start: (channel: SequenceChannel, flow?: "qr" | "password" | "cookies") =>
        rpc.senderAccounts.matrixStart({
          channel,
          acceptedRisk: true as const,
          ...(flow ? { flow } : {}),
        }),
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
    bridged: bridged.data ?? [],
    bridge,
    async reload() {
      await queryClient.invalidateQueries({ queryKey: accountsKey });
    },
    async connect(channel, provider = "gmail") {
      if (channel !== "email") {
        throw new Error("This channel connects through a bridge.");
      }
      // E-mail is the person's Gmail or Outlook through Composio, the same connection as in Connect apps.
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
        undefined,
        provider,
      );
      await queryClient.invalidateQueries({ queryKey: accountsKey });
    },
    async disconnect(channel) {
      if (channel === "email") {
        await disconnectMailbox({
          list: () => rpc.connections.list(),
          revoke: (input) => rpc.connections.revoke(input),
        });
      }
      // Also clears a legacy row for the channel, when there is one.
      await rpc.senderAccounts.disconnect({ channel });
      await queryClient.invalidateQueries({ queryKey: accountsKey });
    },
  };
}

/**
 * Whether the person's Gmail is connected, so "write an e-mail" opens it instead of the computer's mail app. An
 * Outlook mailbox is no Gmail: its e-mails open in the computer's mail app.
 */
export function useGmailConnected(): boolean {
  const queries = useSpaceQueries();
  const queryKey = queries.connections?.list
    ? queries.connections.list.queryOptions().queryKey
    : (["connections", "list"] as const);
  const connections = useQuery({
    queryKey,
    queryFn: () => rpc.connections.list(),
    enabled: typeof rpc.connections?.list === "function",
  });
  return (connections.data ?? []).some(
    (row) =>
      row.connectorId === "composio" && row.provider === "gmail" && row.status === "connected",
  );
}
