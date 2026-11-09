import type { LgpdKind } from "@althius/contracts";
import { useQuery } from "@tanstack/react-query";
import type { CommitteeConnector } from "../../pages/accounts/committee-search";
import { useLgpd } from "../discovery/use-discovery";
import { useSpaceQueries } from "../query";

/** The apps a committee search may use besides the platform's own intelligence, as Composio names them. */
const COMMITTEE_APPS = [
  { id: "apollo", name: "Apollo" },
  { id: "hunter", name: "Hunter" },
  { id: "clay", name: "Clay" },
  { id: "lusha", name: "Lusha" },
  { id: "apify", name: "Apify" },
] as const;

const TERM: LgpdKind = "committee_enrichment";

/** Which of those apps the workspace has connected, and whether this person has accepted the data term. */
export function useCommitteeSources(): {
  connectors: CommitteeConnector[];
  lgpd: { remembered: boolean; accept(remember: boolean): Promise<void> };
} {
  const queries = useSpaceQueries();
  const connections = useQuery(queries.connections.list.queryOptions());
  const lgpd = useLgpd(TERM);
  const connected = new Set(
    (connections.data ?? [])
      .filter((row) => row.connectorId === "composio" && row.status === "connected")
      .map((row) => row.provider),
  );
  return {
    connectors: COMMITTEE_APPS.map((app) => ({ ...app, connected: connected.has(app.id) })),
    lgpd: { remembered: lgpd.remembered, accept: lgpd.accept },
  };
}
