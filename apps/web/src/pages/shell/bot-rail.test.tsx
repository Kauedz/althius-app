// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

import { BotRail } from "./bot-rail";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const BOTS = [
  {
    id: "bot-1",
    spaceId: "space-1",
    name: "Vesper",
    title: "",
    color: "#F7054F",
    avatarSet: "althius" as const,
    notifyOnFinish: true,
    pinned: true,
    sectionId: null,
    parentBotId: null,
    unread: false,
    status: "idle" as const,
    preview: "Latest account signal summary",
    updatedAt: "2026-11-18T12:00:00.000Z",
    runErrorId: null,
  },
  {
    id: "bot-2",
    spaceId: "space-1",
    name: "Atlas",
    title: "",
    color: "#3FA878",
    avatarSet: "althius" as const,
    notifyOnFinish: true,
    pinned: false,
    sectionId: null,
    parentBotId: null,
    unread: true,
    status: "working" as const,
    preview: "Scanning LinkedIn posts",
    updatedAt: "2026-11-18T13:00:00.000Z",
    runErrorId: null,
  },
];

async function mount(mini = false, inModule = false) {
  const onIntegrations = vi.fn();
  const onSearch = vi.fn();
  const openSpaceChat = vi.fn();
  await act(async () => {
    root.render(
      <BotRail
        mini={mini}
        inModule={inModule}
        sidebarGroups={[
          {
            key: "pinned",
            title: "Pinned",
            subtitle: undefined,
            sectionId: null,
            spaceId: "space-1",
            spaceName: "Default",
            showLock: false,
            emptySpaceId: undefined,
            canRenameSpace: false,
            canDeleteSpace: false,
            canOpenSpaceSettings: false,
            bots: [
              { kind: "bot", chat: BOTS[0]!, id: BOTS[0]!.id, pinned: true, sectionId: null },
              { kind: "bot", chat: BOTS[1]!, id: BOTS[1]!.id, pinned: false, sectionId: null },
            ],
          },
        ]}
        collapsedSidebarSections={new Set()}
        bootstrapMe={{ spaceId: "space-1" }}
        botSections={[]}
        spaces={[]}
        bots={BOTS as never[]}
        rosterDropKey={null}
        setRosterDropKey={vi.fn()}
        rosterDropAction={() => null}
        applyRosterDrop={vi.fn()}
        openSpaceChat={openSpaceChat}
        spaceMenuAnchor={{ current: null }}
        setSpaceMenu={vi.fn()}
        setRenameSectionTarget={vi.fn()}
        setDeleteSectionTarget={vi.fn()}
        toggleSidebarSection={vi.fn()}
        inGroup={false}
        active={{ id: "bot-1" }}
        activeGroup={undefined}
        dismissedRunErrorIds={new Set()}
        displayedRunError={null}
        draggedBotId={null}
        setDraggedBotId={vi.fn()}
        botMenu={null}
        setBotMenu={vi.fn()}
        reorderRosterBot={vi.fn()}
        activeSnapshot={null}
        botMenuContent={null}
        createMenuOpen={false}
        setCreateMenuOpen={vi.fn()}
        setMobileSidebarOpen={vi.fn()}
        setPanel={vi.fn()}
        navigate={vi.fn()}
        setNewSpaceOpen={vi.fn()}
        setCreateBotOpen={vi.fn()}
        onIntegrations={onIntegrations}
        onSearch={onSearch}
        accountMenu={
          <button type="button" data-testid="user-menu-trigger">
            User
          </button>
        }
      />,
    );
  });
  return { onIntegrations, onSearch, openSpaceChat };
}

describe("BotRail", () => {
  it("marks active bot with aria-current and navigates with ArrowDown/ArrowUp", async () => {
    await mount(false);
    const items = [...host.querySelectorAll<HTMLButtonElement>('[data-rail-item="true"]')];
    expect(items).toHaveLength(2);
    expect(items[0]?.getAttribute("aria-current")).toBe("page");
    expect(items[0]?.tabIndex).toBe(0);
    expect(items[1]?.tabIndex).toBe(-1);

    await act(async () => {
      items[0]?.focus();
      items[0]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(document.activeElement).toBe(items[1]);
    expect(items[1]?.tabIndex).toBe(0);
  });

  it("clears bot selection when a workspace module section is open", async () => {
    await mount(false, true);
    const items = [...host.querySelectorAll<HTMLButtonElement>('[data-rail-item="true"]')];
    expect(items).toHaveLength(2);
    expect(items.every((item) => item.getAttribute("aria-current") === null)).toBe(true);
  });

  it("has no panel restore trigger; search opens from the rail; roster ids only in mini mode", async () => {
    const expanded = await mount(false);
    expect(host.querySelector('[data-testid="restore-bots-sidebar"]')).toBeNull();
    expect(host.querySelector('[data-roster-bot-id="bot-1"]')).toBeNull();
    await act(async () => {
      host.querySelector<HTMLElement>('[data-testid="rail-apps-trigger"]')?.click();
    });
    expect(expanded.onIntegrations).toHaveBeenCalledOnce();

    const mini = await mount(true);
    expect(host.querySelector('[data-roster-bot-id="bot-1"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="restore-bots-sidebar"]')).toBeNull();
    await act(async () => {
      host.querySelector<HTMLElement>('[data-testid="rail-search-trigger"]')?.click();
    });
    expect(mini.onSearch).toHaveBeenCalledOnce();
  });
});
