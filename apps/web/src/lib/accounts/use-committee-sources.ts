import type { LgpdKind } from "@althius/contracts";
import { useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import type { CommitteeConnector } from "../../pages/accounts/committee-search";
import { useLgpd } from "../discovery/use-discovery";
import { useSpaceQueries } from "../query";

/** The internal apps a committee search may use besides the platform's own intelligence. */
const COMMITTEE_APPS = [
  { id: "apollo", internalName: "Apollo" },
  { id: "hunter", internalName: "Hunter" },
  { id: "clay", internalName: "Clay" },
  { id: "lusha", internalName: "Lusha" },
  { id: "apify", internalName: "Apify" },
] as const;

const TERM: LgpdKind = "committee_enrichment";

/** Returns the neutral, user-facing label for each provider source. */
export function useCommitteeSourceLabels(): (id: string) => string | undefined {
  const { t } = useLingui();
  const labels: Record<string, string> = {
    apollo: t`Professional profiles`,
    hunter: t`Email finder`,
    clay: t`Public records`,
    lusha: t`Phone finder`,
    apify: t`Company website`,
  };
  return (id: string) => labels[id];
}

/** Which of those apps the workspace has connected, and whether this person has accepted the data term. */
export function useCommitteeSources(): {
  connectors: CommitteeConnector[];
  lgpd: { remembered: boolean; accept(remember: boolean): Promise<void> };
} {
  const sourceLabel = useCommitteeSourceLabels();
  const queries = useSpaceQueries();
  const connections = useQuery(queries.connections.list.queryOptions());
  const lgpd = useLgpd(TERM);
  const connected = new Set(
    (connections.data ?? [])
      .filter((row) => row.connectorId === "composio" && row.status === "connected")
      .map((row) => row.provider),
  );
  return {
    connectors: COMMITTEE_APPS.map((app) => ({
      id: app.id,
      name: sourceLabel(app.id) ?? app.id,
      internalName: app.internalName,
      connected: connected.has(app.id),
    })),
    lgpd: { remembered: lgpd.remembered, accept: lgpd.accept },
  };
}
