import type { LgpdKind } from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CommitteeConnector } from "../../pages/accounts/committee-search";
import { useLgpd } from "../discovery/use-discovery";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";
import { connectComposioApp } from "../sequences/mailbox";
import { COMMITTEE_APP_PROVIDERS } from "./committee-methods";

const TERM: LgpdKind = "committee_enrichment";

/** The apps a method may use, with the names they carry: the person connected them, so they are named. */
const APP_NAMES: Record<(typeof COMMITTEE_APP_PROVIDERS)[number], string> = {
  apollo: "Apollo",
  clay: "Clay",
  hunter: "Hunter.io",
};

/** Which of those apps the workspace has connected, and whether this person has accepted the data term. */
export function useCommitteeSources(): {
  connectors: CommitteeConnector[];
  lgpd: { remembered: boolean; accept(remember: boolean): Promise<void> };
  /** Opens that app's own authorization and waits for it, so the person never has to look for it in Connectors. */
  connect(id: string, signal: AbortSignal): Promise<"connected" | "pending" | "aborted">;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const connections = useQuery(queries.connections.list.queryOptions());
  const lgpd = useLgpd(TERM);
  const connected = new Set(
    (connections.data ?? [])
      .filter((row) => row.connectorId === "composio" && row.status === "connected")
      .map((row) => row.provider),
  );
  return {
    connectors: COMMITTEE_APP_PROVIDERS.map((id) => ({
      id,
      name: APP_NAMES[id],
      connected: connected.has(id),
    })),
    lgpd: { remembered: lgpd.remembered, accept: lgpd.accept },
    async connect(id, signal) {
      const name = APP_NAMES[id as keyof typeof APP_NAMES] ?? id;
      const result = await connectComposioApp(
        {
          begin: (input) => rpc.connections.begin(input),
          complete: (input) => rpc.connections.complete(input),
          list: () => rpc.connections.list(),
          openUrl: (url) => window.open(url, `althius-${id}-connect`, "popup,width=560,height=720"),
        },
        { connectorId: "composio", provider: id, displayName: name },
        signal,
      );
      await queryClient.invalidateQueries({ queryKey: queries.connections.list.key() });
      return result;
    },
  };
}
