import type { LgpdKind } from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CommitteeConnector } from "../../pages/accounts/committee-search";
import { useLgpd } from "../discovery/use-discovery";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";
import { connectComposioApp } from "../sequences/mailbox";
import { COMMITTEE_APP_PROVIDERS } from "./committee-methods";

const TERM: LgpdKind = "committee_enrichment";

/** The providers a workspace may connect for buying-committee search (Composio OAuth + Treg.to API key). */
const APP_NAMES: Record<(typeof COMMITTEE_APP_PROVIDERS)[number], string> = {
  apollo: "Apollo",
  clay: "Clay",
  hunter: "Hunter.io",
  lusha: "Lusha",
  tomba: "Tomba",
  treg: "Treg.to",
};

/** Which committee providers the workspace has connected, and whether this person has accepted the data term. */
export function useCommitteeSources(): {
  connectors: CommitteeConnector[];
  lgpd: { remembered: boolean; accept(remember: boolean): Promise<void> };
  /** Opens a Composio app's OAuth authorization and waits for it. */
  connect(id: string, signal: AbortSignal): Promise<"connected" | "pending" | "aborted">;
  /** Saves a workspace-scoped Treg.to API key (never logged or returned). */
  saveTregKey(token: string): Promise<void>;
  /** Removes the workspace-scoped Treg.to API key. */
  removeTregKey(): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const connections = useQuery(queries.connections.list.queryOptions());
  const tregStatus = useQuery({
    queryKey: ["workspace-treg-status"],
    queryFn: async () => {
      if (typeof rpc.enrichmentSetup?.workspaceTregStatus !== "function") {
        return { configured: false };
      }
      return rpc.enrichmentSetup.workspaceTregStatus();
    },
  });
  const lgpd = useLgpd(TERM);
  const connected = new Set(
    (connections.data ?? [])
      .filter((row) => row.connectorId === "composio" && row.status === "connected")
      .map((row) => row.provider),
  );
  if (tregStatus.data?.configured) {
    connected.add("treg");
  }
  return {
    connectors: COMMITTEE_APP_PROVIDERS.map((id) => ({
      id,
      name: APP_NAMES[id],
      connected: connected.has(id),
      authKind: id === "treg" ? "api_key" : "oauth",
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
    async saveTregKey(token) {
      await rpc.enrichmentSetup.saveWorkspaceTreg({ token });
      await queryClient.invalidateQueries({ queryKey: ["workspace-treg-status"] });
    },
    async removeTregKey() {
      await rpc.enrichmentSetup.removeWorkspaceTreg();
      await queryClient.invalidateQueries({ queryKey: ["workspace-treg-status"] });
    },
  };
}
