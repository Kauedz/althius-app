import type { LgpdKind } from "@althius/contracts";
import { useQuery } from "@tanstack/react-query";
import type { CommitteeConnector } from "../../pages/accounts/committee-search";
import { useLgpd } from "../discovery/use-discovery";
import { useSpaceQueries } from "../query";
import { COMMITTEE_APP_PROVIDERS } from "./committee-methods";

const TERM: LgpdKind = "committee_enrichment";

/** The apps a method may use, with the names they carry: the person connected them, so they are named. */
const APP_NAMES: Record<(typeof COMMITTEE_APP_PROVIDERS)[number], string> = {
  apollo: "Apollo",
  clay: "Clay",
};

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
    connectors: COMMITTEE_APP_PROVIDERS.map((id) => ({
      id,
      name: APP_NAMES[id],
      connected: connected.has(id),
    })),
    lgpd: { remembered: lgpd.remembered, accept: lgpd.accept },
  };
}
