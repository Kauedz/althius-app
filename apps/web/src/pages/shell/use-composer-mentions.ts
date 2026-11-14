import type {
  Bot,
  Connection,
  ConnectionCatalogItem,
  Group,
  GroupMember,
  GroupPerson,
  Routine,
} from "@althius/contracts";
import {
  buildComposerMentionOptions,
  createRoutineMentionBatcher,
  mentionConnectorsFrom,
} from "@althius/core";
import { useLingui } from "@lingui/react/macro";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { connectedAppMarks } from "../../lib/connected-apps";
import { cronLabels } from "../../lib/cron";
import type { SpaceQueries } from "../../lib/query";
import { queryClient } from "../../lib/query";
import type { createSpaceRpc } from "../../lib/rpc";

function routineListData(results: Array<{ data?: Routine[] }>) {
  return results.map((result) => result.data);
}

function connectedAppMarksOf(
  data: { catalog: ConnectionCatalogItem[] | null; connections: Connection[] | null } | undefined,
) {
  return data?.catalog && data.connections ? connectedAppMarks(data.catalog, data.connections) : [];
}

/** What the composer can @mention, and the connected apps the sidebar footer shows. */
export function useComposerMentions({
  rpc,
  queries,
  bots,
  groups,
  inGroup,
  groupId,
  groupMembers,
  groupPeople,
  userId,
  integrationsOpen,
  initialBotsLoaded,
}: {
  rpc: ReturnType<typeof createSpaceRpc>;
  queries: SpaceQueries;
  bots: Bot[];
  groups: Group[];
  inGroup: boolean;
  groupId: string | undefined;
  /** The open group's bots: in a group shared with you they are someone else's, yet you can name them. */
  groupMembers?: GroupMember[];
  /** The people who share the open group, and who you are among them. */
  groupPeople?: GroupPerson[];
  userId?: string | null;
  integrationsOpen: boolean;
  initialBotsLoaded: boolean;
}) {
  const { i18n } = useLingui();
  const loadRoutineMentions = useMemo(
    () =>
      createRoutineMentionBatcher(
        (botIds, signal) => rpc.routines.listForMentions({ botIds }, { signal }),
        (botId, signal) => rpc.routines.list({ botId }, { signal }),
      ),
    [rpc],
  );
  const routineLists = useQueries({
    queries: bots.map((bot) => ({
      ...queries.routines.list.queryOptions({ input: { botId: bot.id } }),
      queryFn: ({ signal }: { signal: AbortSignal }) => loadRoutineMentions(bot.id, signal),
    })),
    combine: routineListData,
  });
  const mentionRoutines = useMemo(
    () =>
      bots.flatMap((bot, index) =>
        (routineLists[index] ?? []).map((routine) => ({ ...routine, botName: bot.name })),
      ),
    [bots, routineLists],
  );
  const composerConnections = useQuery({
    queryKey: [...queries.connections.catalog.queryKey({ input: {} }), "with-connections"],
    // The catalog call reconciles connection rows, so list them after it.
    queryFn: async () => {
      const catalog = await rpc.connections.catalog({}).catch(() => null);
      const connections = await rpc.connections.list().catch(() => null);
      return { catalog, connections };
    },
    enabled: initialBotsLoaded,
  });
  // Apps can change in the integrations overlay; leaving it refreshes what the composer offers.
  const wasIntegrationsOpen = useRef(integrationsOpen);
  useEffect(() => {
    if (wasIntegrationsOpen.current && !integrationsOpen) {
      void queryClient.invalidateQueries({ queryKey: queries.connections.key() });
    }
    wasIntegrationsOpen.current = integrationsOpen;
  }, [integrationsOpen, queries]);
  // A changed roster refreshes connection data too.
  const mentionBotsKey = useMemo(
    () => bots.map((bot) => `${bot.id}:${bot.name}`).join(","),
    [bots],
  );
  const connectionsRoster = useRef<string | null>(null);
  useEffect(() => {
    if (!initialBotsLoaded) return;
    const previous = connectionsRoster.current;
    connectionsRoster.current = mentionBotsKey;
    if (previous !== null && previous !== mentionBotsKey) void composerConnections.refetch();
  }, [initialBotsLoaded, mentionBotsKey]);
  const [footerLogos, setFooterLogos] = useState(() =>
    connectedAppMarksOf(composerConnections.data),
  );
  useEffect(() => {
    if (composerConnections.data?.catalog && composerConnections.data.connections) {
      setFooterLogos(connectedAppMarksOf(composerConnections.data));
    }
  }, [composerConnections.data]);
  // The companies and people a message can name; read once the roster is in, and kept for a few minutes.
  const mentionCompanies = useQuery({
    queryKey: ["composer-mention-companies"],
    queryFn: () => rpc.accounts.list({}),
    enabled: initialBotsLoaded,
    staleTime: 5 * 60_000,
  });
  const mentionContacts = useQuery({
    queryKey: ["composer-mention-contacts"],
    queryFn: () => rpc.contacts.list({}),
    enabled: initialBotsLoaded,
    staleTime: 5 * 60_000,
  });
  const mentionConnectors = useMemo(() => {
    const { catalog, connections } = composerConnections.data ?? {};
    return bots.length === 0 ? [] : mentionConnectorsFrom(connections ?? [], catalog ?? []);
  }, [bots.length, composerConnections.data]);
  const composerMentionTargets = useMemo(
    () =>
      buildComposerMentionOptions({
        query: "",
        includeEveryone: inGroup,
        people: inGroup
          ? (groupPeople ?? [])
              .filter((person) => person.userId !== userId)
              .map((person) => ({ userId: person.userId, name: person.name }))
          : [],
        currentGroupId: groupId,
        bots: [
          ...bots.map((bot) => ({
            id: bot.id,
            name: bot.name,
            color: bot.color,
            avatarSet: bot.avatarSet,
          })),
          ...(inGroup
            ? (groupMembers ?? [])
                .filter((member) => !bots.some((bot) => bot.id === member.botId))
                .map((member) => ({
                  id: member.botId,
                  name: member.name,
                  color: member.color,
                  avatarSet: member.avatarSet,
                }))
            : []),
        ],
        groups: groups.map((group) => ({ id: group.id, name: group.name })),
        routines: mentionRoutines.map((routine) => ({
          id: routine.id,
          name: routine.name,
          crons: routine.crons,
          botId: routine.botId,
          botName: routine.botName,
        })),
        connectors: mentionConnectors,
        companies: (mentionCompanies.data ?? []).map((account) => ({
          id: account.id,
          name: account.name,
          domain: account.domain,
        })),
        contacts: (mentionContacts.data ?? []).map((contact) => ({
          id: contact.id,
          name: contact.name,
          accountId: contact.accountId,
          accountName: contact.accountName,
          role: contact.role,
        })),
        cronLabels: cronLabels(i18n.locale),
      }),
    [
      bots,
      groupId,
      groupMembers,
      groupPeople,
      groups,
      i18n.locale,
      userId,
      inGroup,
      mentionCompanies.data,
      mentionConnectors,
      mentionContacts.data,
      mentionRoutines,
    ],
  );
  return { composerMentionTargets, footerLogos, setFooterLogos };
}
