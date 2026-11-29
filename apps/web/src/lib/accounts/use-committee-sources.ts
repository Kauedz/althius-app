import type { LgpdKind } from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CommitteeConnector } from "../../pages/accounts/committee-search";
import { useLgpd } from "../discovery/use-discovery";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";
import { connectComposioApp } from "../sequences/mailbox";
import { COMMITTEE_APP_PROVIDERS } from "./committee-methods";

const TERM: LgpdKind = "committee_enrichment";

const BYOK_PROVIDERS = new Set(["treg", "kipflow", "speedio", "lusha", "tomba"]);

/**
 * The providers a workspace may connect for buying-committee search (Composio OAuth + workspace BYOK API keys for
 * Treg.to, Kipflow and Speedio).
 */
const APP_NAMES: Record<(typeof COMMITTEE_APP_PROVIDERS)[number], string> = {
  apollo: "Apollo",
  clay: "Clay",
  hunter: "Hunter.io",
  lusha: "Lusha",
  tomba: "Tomba",
  treg: "Treg.to",
  kipflow: "Kipflow",
  speedio: "Speedio",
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
  /** Saves workspace-scoped BYOK credentials for Treg.to, Kipflow, Speedio, Lusha or Tomba. */
  saveByokProvider(
    input:
      | { provider: "treg" | "kipflow" | "lusha"; token: string }
      | { provider: "speedio"; username: string; password: string }
      | { provider: "tomba"; token: string; secret: string },
  ): Promise<void>;
  /** Removes workspace-scoped BYOK credentials for a provider. */
  removeByokProvider(provider: "treg" | "kipflow" | "speedio" | "lusha" | "tomba"): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const connections = useQuery(queries.connections.list.queryOptions());
  const byokStatus = useQuery({
    queryKey: ["workspace-committee-providers-status"],
    queryFn: async () => {
      if (typeof rpc.enrichmentSetup?.workspaceCommitteeProvidersStatus === "function") {
        return rpc.enrichmentSetup.workspaceCommitteeProvidersStatus();
      }
      if (typeof rpc.enrichmentSetup?.workspaceTregStatus === "function") {
        const res = await rpc.enrichmentSetup.workspaceTregStatus();
        return {
          treg: res.configured,
          kipflow: false,
          speedio: false,
          rejected: {} as Record<string, boolean>,
        };
      }
      return {
        treg: false,
        kipflow: false,
        speedio: false,
        rejected: {} as Record<string, boolean>,
      };
    },
  });
  const lgpd = useLgpd(TERM);
  const connected = new Set(
    (connections.data ?? [])
      .filter((row) => row.connectorId === "composio" && row.status === "connected")
      .map((row) => row.provider),
  );
  const rejected: Record<string, boolean> = byokStatus.data?.rejected ?? {};
  if (byokStatus.data?.treg) connected.add("treg");
  if (byokStatus.data?.kipflow) connected.add("kipflow");
  if (byokStatus.data?.speedio) connected.add("speedio");
  if (byokStatus.data && "lusha" in byokStatus.data && byokStatus.data.lusha)
    connected.add("lusha");
  if (byokStatus.data && "tomba" in byokStatus.data && byokStatus.data.tomba)
    connected.add("tomba");
  return {
    connectors: COMMITTEE_APP_PROVIDERS.map((id) => ({
      id,
      name: APP_NAMES[id],
      connected: connected.has(id),
      ...(rejected[id] ? { rejected: true } : {}),
      authKind: BYOK_PROVIDERS.has(id) ? "api_key" : "oauth",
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
      await queryClient.invalidateQueries({ queryKey: ["workspace-committee-providers-status"] });
    },
    async removeTregKey() {
      await rpc.enrichmentSetup.removeWorkspaceTreg();
      await queryClient.invalidateQueries({ queryKey: ["workspace-committee-providers-status"] });
    },
    async saveByokProvider(input) {
      await rpc.enrichmentSetup.saveWorkspaceCommitteeProvider(input);
      await queryClient.invalidateQueries({ queryKey: ["workspace-committee-providers-status"] });
    },
    async removeByokProvider(provider) {
      await rpc.enrichmentSetup.removeWorkspaceCommitteeProvider({ provider });
      await queryClient.invalidateQueries({ queryKey: ["workspace-committee-providers-status"] });
    },
  };
}
