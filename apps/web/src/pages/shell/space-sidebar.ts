import { groupBotsForSidebar } from "@althius/core";

type SidebarChat = {
  id: string;
  name: string;
  preview?: string | null;
  pinned: boolean;
  sectionId: string | null;
};

type SidebarSpace<TBot extends SidebarChat, TGroup extends SidebarChat> = {
  id: string;
  name: string;
  /** The user's default space; its stored name "Personal" is shown translated (Pessoal) without renaming it. */
  isDefault?: boolean;
  canRename?: boolean;
  canDelete?: boolean;
  bots: readonly TBot[];
  groups: readonly TGroup[];
  botSections: readonly { id: string; name: string }[];
};

function spaceHeaderMenu(space: { canRename?: boolean; canDelete?: boolean }, hostsMenu: boolean) {
  return {
    canRenameSpace: hostsMenu && space.canRename === true,
    canDeleteSpace: hostsMenu && space.canDelete === true,
    // Every member can open a space's settings, so the menu does not depend on rename or delete.
    canOpenSpaceSettings: hostsMenu,
  };
}

export async function commitSpaceRename(input: {
  rename: () => Promise<void>;
  apply: () => void;
  refresh: () => Promise<void>;
}): Promise<void> {
  await input.rename();
  input.apply();
  await input.refresh().catch(() => undefined);
}

export function sidebarGroupsForSpaces<TBot extends SidebarChat, TGroup extends SidebarChat>(
  spaces: readonly SidebarSpace<TBot, TGroup>[],
  query: string,
  labels?: { pinned: string; unassigned: string; defaultSpace?: string },
) {
  const needle = query.toLowerCase();
  const showSpaceNames = spaces.length > 1;
  // O espaço padrão nasce com o nome "Personal" (packages/db/src/bootstrap-user.ts). Mostra "Pessoal" em pt-BR só na
  // tela; o nome guardado não muda, e um espaço que o usuário chamou de "Personal" continua como está.
  const displayName = (space: SidebarSpace<TBot, TGroup>) =>
    space.isDefault && space.name === "Personal" && labels?.defaultSpace
      ? labels.defaultSpace
      : space.name;
  return spaces.flatMap((space) => {
    const visibleBots = space.bots.filter((bot) =>
      `${bot.name} ${bot.preview ?? ""}`.toLowerCase().includes(needle),
    );
    const visibleGroups = space.groups.filter((group) =>
      `${group.name} ${group.preview ?? ""}`.toLowerCase().includes(needle),
    );
    const grouped = groupBotsForSidebar(
      [
        ...visibleBots.map((chat) => ({ kind: "bot" as const, chat })),
        ...visibleGroups.map((chat) => ({ kind: "group" as const, chat })),
      ].map((item) => ({
        ...item,
        id: item.chat.id,
        pinned: item.chat.pinned,
        sectionId: item.chat.sectionId,
      })),
      space.botSections,
      { labels },
    );
    // Keep destinations visible after their last bot is dragged out. Search
    // still hides empty lists, and spaces without sections keep their old layout.
    if (!needle && space.botSections.length > 0 && grouped.length > 0) {
      for (const section of space.botSections) {
        const key = `section:${section.id}`;
        if (!grouped.some((group) => group.key === key)) {
          grouped.push({ key, title: section.name, bots: [] });
        }
      }
      if (!grouped.some((group) => group.key === "unassigned")) {
        grouped.push({ key: "unassigned", title: labels?.unassigned ?? "Unassigned", bots: [] });
      }
      const order = [
        "pinned",
        ...space.botSections.map((section) => `section:${section.id}`),
        "unassigned",
      ];
      grouped.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    }
    const sections = grouped.map((group, index) => ({
      ...group,
      sectionId: group.key.startsWith("section:") ? group.key.slice("section:".length) : null,
      key: showSpaceNames ? `space:${space.id}:${group.key}` : group.key,
      // A header holding the space menu is never blank, even for the only space.
      title: showSpaceNames
        ? displayName(space)
        : index === 0 && !group.title
          ? displayName(space)
          : group.title,
      subtitle: showSpaceNames && group.title ? group.title : undefined,
      showLock: showSpaceNames,
      emptySpaceId: undefined as string | undefined,
      spaceId: space.id,
      spaceName: displayName(space),
      ...spaceHeaderMenu(space, index === 0),
    }));
    if (sections.length > 0) return sections;
    // Keep empty spaces selectable; chat clicks are the only switch control.
    if (needle && (space.bots.length > 0 || space.groups.length > 0)) return [];
    // Saved sections stay listed under the placeholder so they can still be
    // renamed or deleted after their last chat leaves.
    const emptySections = needle
      ? []
      : space.botSections.map((section) => ({
          key: showSpaceNames ? `space:${space.id}:section:${section.id}` : `section:${section.id}`,
          title: showSpaceNames ? displayName(space) : section.name,
          subtitle: showSpaceNames ? section.name : undefined,
          bots: [] as (typeof sections)[number]["bots"],
          sectionId: section.id as string | null,
          showLock: showSpaceNames,
          emptySpaceId: undefined as string | undefined,
          spaceId: space.id,
          spaceName: displayName(space),
          ...spaceHeaderMenu(space, false),
        }));
    // A lone space is the selected one, so its settings stay in the account menu too.
    const lone = !showSpaceNames && !space.canRename && !space.canDelete;
    if (lone && (needle || emptySections.length > 0)) {
      return emptySections;
    }
    return [
      {
        key: showSpaceNames ? `space:${space.id}:empty` : `space:${space.id}:actions`,
        title: displayName(space),
        subtitle: undefined,
        bots: [],
        sectionId: null,
        showLock: showSpaceNames,
        emptySpaceId: showSpaceNames ? space.id : undefined,
        spaceId: space.id,
        spaceName: displayName(space),
        ...spaceHeaderMenu(space, true),
      },
      ...emptySections,
    ];
  });
}

/** Count the unread flags the roster renders. Pass unfiltered groups for the app badge. */
export function countUnreadChats(
  sections: readonly { bots: readonly { chat: { unread?: boolean } }[] }[],
): number {
  return sections.reduce(
    (count, section) => count + section.bots.filter((item) => item.chat.unread).length,
    0,
  );
}

/**
 * Copiado do OpenBot: packages/ui/src/features/sidebar/SidebarWaitingGroup.tsx ("Precisa de você"). Chats that wait
 * for the person (a question, an approval, a takeover) move out of their section into one group on top, so they are
 * the first thing seen; the group carries no space menu.
 */
export const WAITING_GROUP_KEY = "waiting";

function isWaitingItem(item: { kind: string; chat: object }): boolean {
  return item.kind === "bot" && (item.chat as { status?: unknown }).status === "waiting_input";
}

export function withWaitingGroup<
  G extends {
    key: string;
    title?: string | null;
    subtitle?: string | null;
    sectionId: string | null;
    canRenameSpace: boolean;
    canDeleteSpace: boolean;
    canOpenSpaceSettings: boolean;
    bots: { kind: string; chat: object }[];
  },
>(groups: G[], title: string): G[] {
  const waiting = groups.flatMap((group) => group.bots.filter(isWaitingItem));
  const first = groups[0];
  if (waiting.length === 0 || !first) return groups;
  const rest = groups
    .map((group) => ({ group, bots: group.bots.filter((item) => !isWaitingItem(item)) }))
    // Pinned or unassigned lists the move emptied go away; sections always stay as drop targets.
    .filter(
      ({ group, bots }) => bots.length > 0 || group.bots.length === 0 || group.sectionId !== null,
    )
    .map(({ group, bots }) => ({ ...group, bots }));
  return [
    {
      ...first,
      key: WAITING_GROUP_KEY,
      title,
      subtitle: undefined,
      sectionId: null,
      canRenameSpace: false,
      canDeleteSpace: false,
      canOpenSpaceSettings: false,
      bots: waiting,
    },
    ...rest,
  ];
}
