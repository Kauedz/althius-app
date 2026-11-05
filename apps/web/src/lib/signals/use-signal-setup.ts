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

/** What the workspace has connected for its signals, and whether this person may add keys. */
export function useSignalConnections(): {
  connected: ReadonlySet<SignalConnectorId>;
  canManage: boolean;
  saveApify(token: string): Promise<void>;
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
    canManage: query.data?.canManage ?? false,
    async saveApify(token) {
      await rpc.signalConnectors.save({ connectorId: "apify", token });
      await reload();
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
  approve(id: string, message: string): Promise<ProbeSendError | null>;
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
    async approve(id, message) {
      const result = await rpc.signalProbes.approve({ id, message });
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
