import type {
  MatrixLoginState,
  ProbeSendError,
  ProbeSetup,
  SequenceChannel,
} from "@althius/contracts";
import type { SignalConnectorId } from "@althius/core/signal-catalog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";
import { type ComposioApp, connectComposioApp } from "../sequences/mailbox";

/** Apify for the signals is the Composio app of that name, connected like Gmail. */
export const APIFY_APP = {
  connectorId: "composio",
  provider: "apify",
  displayName: "Data source",
} as const satisfies ComposioApp;

/** What the workspace has connected for its signals, and whether this person may connect Apify. */
export function useSignalConnections(): {
  connected: ReadonlySet<SignalConnectorId>;
  /** Composio is set up here, so Apify can be connected. */
  apifyAvailable: boolean;
  canManage: boolean;
  /** Opens Composio's Apify authorization and waits for it, like the Gmail of the sequences. */
  connectApify(signal: AbortSignal): Promise<"connected" | "pending" | "aborted">;
  reload(): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const query = useQuery(queries.signalConnectors.get.queryOptions());
  const connected = useMemo(() => {
    const set = new Set<SignalConnectorId>();
    if (query.data?.apify) set.add("apify");
    if (query.data?.whatsappProbe) set.add("whatsapp-probe");
    return set;
  }, [query.data?.apify, query.data?.whatsappProbe]);
  const reload = () =>
    queryClient.invalidateQueries({ queryKey: queries.signalConnectors.get.key() });
  return {
    connected,
    apifyAvailable: query.data?.apifyAvailable ?? false,
    canManage: query.data?.canManage ?? false,
    async connectApify(signal) {
      const result = await connectComposioApp(
        {
          begin: (input) => rpc.connections.begin(input),
          complete: (input) => rpc.connections.complete(input),
          list: () => rpc.connections.list(),
          openUrl: (url) => window.open(url, "althius-apify-connect", "popup,width=560,height=720"),
        },
        APIFY_APP,
        signal,
      );
      await reload();
      return result;
    },
    reload,
  };
}

const PROBE = "signal_probe" as const;

/** The hidden-customer tests: the WhatsApp they go out of, the month's quota, and the drafts to approve. */
export function useProbeSetup(enabled: boolean): {
  setup: ProbeSetup | undefined;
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
  /** Sends a draft, to another number when one is given; a number without WhatsApp is not charged. */
  approve(id: string, message: string, phone?: string): Promise<ProbeSendError | null>;
  reject(id: string): Promise<void>;
  disconnect(): Promise<void>;
  reload(): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const query = useQuery({ ...queries.signalProbes.setup.queryOptions(), enabled });
  const reload = async () => {
    await queryClient.invalidateQueries({ queryKey: queries.signalProbes.setup.key() });
    await queryClient.invalidateQueries({ queryKey: queries.signalConnectors.get.key() });
  };
  // One object for the life of the screen, so a login in progress is not restarted by a new render.
  const bridge = useMemo(
    () => ({
      start: (channel: SequenceChannel) =>
        rpc.senderAccounts.matrixStart({ channel, acceptedRisk: true as const, purpose: PROBE }),
      submit: (
        channel: SequenceChannel,
        loginId: string,
        stepId: string,
        values: Record<string, string>,
      ) => rpc.senderAccounts.matrixSubmit({ channel, loginId, stepId, values, purpose: PROBE }),
      wait: (channel: SequenceChannel, loginId: string, stepId: string) =>
        rpc.senderAccounts.matrixWait({ channel, loginId, stepId, purpose: PROBE }),
      cancel: async (channel: SequenceChannel, loginId: string) => {
        await rpc.senderAccounts.matrixCancel({ channel, loginId, purpose: PROBE });
      },
    }),
    [],
  );
  return {
    setup: query.data,
    bridge,
    async approve(id, message, phone) {
      const result = await rpc.signalProbes.approve({ id, message, ...(phone ? { phone } : {}) });
      await reload();
      return result.ok ? null : (result.error ?? "send_failed");
    },
    async reject(id) {
      await rpc.signalProbes.reject({ id });
      await reload();
    },
    async disconnect() {
      await rpc.signalProbes.disconnect();
      await reload();
    },
    reload,
  };
}
