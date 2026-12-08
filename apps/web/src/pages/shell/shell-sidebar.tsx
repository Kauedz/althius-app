import type { Bot, NavLink, ReplyNotice } from "@althius/contracts";
import { accountDisplay } from "@althius/core";
import {
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Sidebar,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Bell, Search, SlidersHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { useState, useSyncExternalStore } from "react";
import { AnnouncementCard, useAnnouncements } from "../../components/AnnouncementCard";
import { IconTooltip } from "../../components/IconTooltip";
import { InviteDialog } from "../../components/InviteDialog";
import { PasskeyOffer } from "../../components/PasskeyOffer";
import { AccountMenu, ConnectAppsPill } from "../../components/SidebarFooter";
import { useBilling } from "../../components/SubscriptionGate";
import { useReplyNotices } from "../../lib/accounts/use-reply-notices";
import { useWaitingApprovals } from "../../lib/approvals/use-pending-approvals";
import { formatBillingDate } from "../../lib/billing";
import {
  getAnnouncementsEnabled,
  getAutomationsPageEnabled,
  getScreensGridEnabled,
  getTeamMapEnabled,
  subscribeAnnouncementsEnabled,
  subscribeAutomationsPageEnabled,
  subscribeScreensGridEnabled,
  subscribeTeamMapEnabled,
} from "../../lib/bootstrap";
import type { BotsSidebarDensity } from "../../lib/bots-sidebar-density-pref";
import type { ShellModuleId } from "../../lib/shell-modules";
import { HELP_PAGE_PATH } from "../../lib/shell-modules";
import { useSignOut } from "../../lib/sign-out";
import { ActivityList } from "../ActivityList";
import { SidebarOnboardingChip } from "../company-graph";
import { SpaceSearchResults } from "../SpaceSearch";
import type { SettingsSection } from "../shell-overlay";
import { ActivityDrawer } from "./activity-drawer";
import { ModuleMenu, RailModuleMenu } from "./module-menu";
import { groupReplyNotices, ReplyNoticeList, useReplyNoticeText } from "./reply-notices";
import { SidebarHeader } from "./sidebar-header";
import { SidebarWideSearch, type SidebarWideTab, SidebarWideTabs } from "./sidebar-wide-controls";
import type { SidebarSearch } from "./use-sidebar-search";

type User = { name?: string | null; email?: string; image?: string | null };

/** What the shell hands the rail to place: the account menu always, module icons only while the panel is closed. */
export type RailSlots = {
  accountMenu: ReactNode;
  modules: ReactNode;
  notices: ReactNode;
};

/**
 * Bell in the rail footer. Onboarding, passkey offer, announcements and the free-plan notice live here
 * instead of stacking up in the sidebar; "Ver toda a atividade" opens the activity drawer.
 */
function RailNotices({
  children,
  replies,
  unread,
  onOpenActivity,
}: {
  children: ReactNode;
  /** The latest replies of the contacts the person follows; `close` shuts the bell when one is opened. */
  replies?: (close: () => void) => ReactNode;
  /** Undismissed announcements and unread replies: drawn as a small count on the bell. */
  unread: number;
  onOpenActivity: () => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const label = unread > 0 ? `${t`Notices`} (${unread})` : t`Notices`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <IconTooltip side="inline-end" label={t`Notices`}>
        <PopoverTrigger
          aria-label={label}
          data-testid="rail-notices-trigger"
          className="t-rail-lift focus-brand app-no-drag relative flex size-9 items-center justify-center rounded-none text-muted-foreground transition-colors duration-150 hover:bg-foreground/[0.06] hover:text-foreground motion-reduce:transition-none"
        >
          <Bell size={18} strokeWidth={1.7} aria-hidden="true" />
          {unread > 0 ? (
            <span
              aria-hidden="true"
              data-testid="rail-notices-badge"
              className="t-badge-pop absolute end-1 top-1 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-primary px-0.5 text-xs font-medium leading-none text-primary-foreground tabular-nums ring-2 ring-sidebar"
            >
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </PopoverTrigger>
      </IconTooltip>
      <PopoverContent
        side="right"
        align="end"
        sideOffset={10}
        data-testid="rail-notices"
        className="app-no-drag w-[320px] gap-3 rounded-2xl p-3"
      >
        <div className="peer space-y-2 empty:hidden">
          {replies?.(() => setOpen(false))}
          {children}
        </div>
        <p className="hidden px-1 text-[13px] text-muted-foreground peer-empty:block">
          <Trans>Nothing new right now.</Trans>
        </p>
        <Button
          variant="ghost"
          size="sm"
          data-testid="rail-notices-activity"
          className="w-full justify-start rounded-lg"
          onClick={() => {
            setOpen(false);
            onOpenActivity();
          }}
        >
          <Trans>See all activity</Trans>
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Grok Bot style shell: on desktop the 64px rail (modules, search, bots, notices, apps, account) is the
 * whole sidebar. Search lives in the Cmd-K dialog and all activity in the bell's drawer; the nav panel
 * below only renders inside the mobile drawer.
 */
export function ShellSidebar({
  isMobile,
  mobileOpen,
  setMobileOpen,
  density,
  collapsed,
  mini,
  setCollapsedPref,
  search,
  bots,
  navigate,
  renderRail,
  roster,
  archived,
  footerLogos,
  user,
  ticketBoardEnabled,
  publishedAppsEnabled,
  computerSettingsEnabled = false,
  isAdmin = false,
  navLinks,
  openSettings,
  openIntegrations,
  openSkills,
  activeModule,
  onSelectModule,
  wideTab = "all",
  onWideTab,
  unreadCount = 0,
  createMenu,
}: {
  isMobile: boolean;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  density: BotsSidebarDensity;
  collapsed: boolean;
  mini: boolean;
  setCollapsedPref: (collapsed: boolean) => void;
  search: SidebarSearch;
  bots: Bot[];
  navigate: (path: string) => void;
  renderRail: (slots: RailSlots) => ReactNode;
  roster: ReactNode;
  archived: ReactNode;
  footerLogos: Array<{ name: string; logo?: string | null }>;
  user: User | undefined;
  ticketBoardEnabled: boolean;
  publishedAppsEnabled?: boolean;
  computerSettingsEnabled?: boolean;
  /** When set, the account menu offers Operador (/admin/intelligence). */
  isAdmin?: boolean;
  navLinks: NavLink[];
  openSettings: (section: SettingsSection) => void;
  openIntegrations: () => void;
  openSkills: () => void;
  /** The module the URL or an open overlay points at. */
  activeModule: ShellModuleId | null;
  onSelectModule: (id: ShellModuleId) => void;
  /** OpenBot wide sidebar tabs on desktop: Todos / Não lidas. */
  wideTab?: SidebarWideTab;
  onWideTab?: (tab: SidebarWideTab) => void;
  unreadCount?: number;
  /** The "+" menu (new bot, group, space), the same one as the rail. */
  createMenu?: ReactNode;
}) {
  const { t, i18n } = useLingui();
  const waitingApprovals = useWaitingApprovals();
  const teamMapEnabled = useSyncExternalStore(
    subscribeTeamMapEnabled,
    getTeamMapEnabled,
    () => false,
  );
  const automationsPageEnabled = useSyncExternalStore(
    subscribeAutomationsPageEnabled,
    getAutomationsPageEnabled,
    () => false,
  );
  const screensGridEnabled = useSyncExternalStore(
    subscribeScreensGridEnabled,
    getScreensGridEnabled,
    () => false,
  );
  const announcementsEnabled = useSyncExternalStore(
    subscribeAnnouncementsEnabled,
    getAnnouncementsEnabled,
    () => false,
  );
  const { status: billing, showPlans } = useBilling();
  const freeUntil =
    billing?.funding === "byok" &&
    billing.byokFreeUntil &&
    new Date(billing.byokFreeUntil) > new Date()
      ? billing.byokFreeUntil
      : null;
  const [menuOpen, setMenuOpen] = useState(false);
  const [wideCreateOpen, setWideCreateOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const referral = billing?.referral;
  const [logOutError, setLogOutError] = useState<string | null>(null);
  const { signingOut, logOut } = useSignOut("/sign-in", (message) => {
    setMenuOpen(true);
    setLogOutError(message);
  });
  const { label: userName, initial: initials } = accountDisplay(user ?? {}, t`You`);
  const announcements = useAnnouncements();
  const replyNoticeText = useReplyNoticeText();
  const openReplyNotice = (notice: ReplyNotice) => {
    void replyNotices.read([notice.id]).catch(() => undefined);
    navigate(`/app/contas/${encodeURIComponent(notice.accountId)}?tab=activity`);
  };
  const replyNotices = useReplyNotices({
    describe: replyNoticeText,
    onOpen: (notice) => openReplyNotice(notice),
  });
  const day = freeUntil ? formatBillingDate(freeUntil, i18n.locale || "en") : "";

  const {
    query,
    setQuery,
    searchOpen,
    setSearchOpen,
    searchHits,
    searchLoading,
    showSpaceSearch,
    jumpToSearchHit,
    activityMode,
    toggleActivityMode,
    activityFilters,
    setActivityFilters,
    activityFiltersExpanded,
    setActivityFiltersExpanded,
    activityFiltersId,
    activityFilterCount,
  } = search;

  const accountMenuNode = (
    <AccountMenu
      mini={mini}
      popoverSide="right"
      popoverAlign="end"
      name={userName}
      initials={initials}
      image={user?.image}
      email={user?.email}
      open={menuOpen}
      onOpenChange={(open) => {
        setMenuOpen(open);
        if (!open) setLogOutError(null);
      }}
      onSettings={() => {
        setMenuOpen(false);
        openSettings("general");
      }}
      onComputerSettings={
        computerSettingsEnabled
          ? () => {
              setMenuOpen(false);
              openSettings("computer");
            }
          : undefined
      }
      onOperator={
        isAdmin
          ? () => {
              setMenuOpen(false);
              setMobileOpen(false);
              navigate("/admin/intelligence");
            }
          : undefined
      }
      onIntegrations={() => {
        setMenuOpen(false);
        openIntegrations();
      }}
      onSkills={() => {
        setMenuOpen(false);
        openSkills();
      }}
      onTeamMap={
        teamMapEnabled
          ? () => {
              setMenuOpen(false);
              setMobileOpen(false);
              navigate("/app/equipe");
            }
          : undefined
      }
      onAutomations={
        automationsPageEnabled
          ? () => {
              setMenuOpen(false);
              setMobileOpen(false);
              navigate("/app/automations");
            }
          : undefined
      }
      onScreens={
        screensGridEnabled
          ? () => {
              setMenuOpen(false);
              setMobileOpen(false);
              navigate("/app/screens");
            }
          : undefined
      }
      onAnnouncements={
        announcementsEnabled
          ? () => {
              setMenuOpen(false);
              setMobileOpen(false);
              navigate("/app/announcements");
            }
          : undefined
      }
      onBoard={
        ticketBoardEnabled
          ? () => {
              setMenuOpen(false);
              setMobileOpen(false);
              navigate("/app/board");
            }
          : undefined
      }
      onPublishedApps={
        publishedAppsEnabled
          ? () => {
              setMenuOpen(false);
              setMobileOpen(false);
              navigate("/app/published-apps");
            }
          : undefined
      }
      links={navLinks}
      onLink={(link) => {
        setMenuOpen(false);
        setMobileOpen(false);
        navigate(`/app/x/${link.id}`);
      }}
      onArtifacts={() => {
        setMenuOpen(false);
        setMobileOpen(false);
        navigate("/app/artifacts");
      }}
      onHelp={() => {
        setMenuOpen(false);
        setMobileOpen(false);
        navigate(HELP_PAGE_PATH);
      }}
      onUsage={() => {
        setMenuOpen(false);
        openSettings("usage");
      }}
      onInvite={
        referral
          ? () => {
              setMenuOpen(false);
              setInviteOpen(true);
            }
          : undefined
      }
      onLogOut={() => {
        setLogOutError(null);
        void logOut();
      }}
      signingOut={signingOut}
      logOutError={logOutError}
    />
  );

  return (
    <>
      <button
        type="button"
        aria-label={t`Close navigation`}
        aria-hidden={mobileOpen ? undefined : true}
        inert={mobileOpen ? undefined : true}
        tabIndex={mobileOpen ? undefined : -1}
        onClick={() => setMobileOpen(false)}
        className={`absolute inset-y-0 end-0 start-[min(calc(100%-48px),312px)] z-30 bg-overlay transition-opacity duration-150 ease-out motion-reduce:transition-none md:hidden ${
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      <Sidebar
        collapsible={isMobile ? "none" : "icon"}
        side={document.documentElement.dir === "rtl" ? "right" : "left"}
        data-testid="bots-sidebar"
        data-space-switch="sidebar"
        inert={isMobile && !mobileOpen ? true : undefined}
        aria-hidden={isMobile && !mobileOpen ? true : undefined}
        data-bots-sidebar-density={density}
        data-collapsed={collapsed ? "true" : "false"}
        className={
          isMobile
            ? `absolute inset-y-0 start-0 z-40 flex w-[calc(100%-48px)] max-w-[312px] shrink-0 flex-row border-e border-edge bg-sidebar transition-transform duration-200 ease-out motion-reduce:transition-none ${mobileOpen ? "translate-x-0" : "-translate-x-full rtl:translate-x-full"}`
            : "h-full overflow-hidden border-edge"
        }
      >
        <div className="flex h-full min-h-0 w-full flex-row overflow-hidden bg-sidebar">
          {/* OpenBot wide sidebar: on desktop the wide panel replaces the rail; the rail stays the folded state. */}
          {isMobile || mini
            ? renderRail({
                accountMenu: accountMenuNode,
                modules:
                  mini && !isMobile ? (
                    <RailModuleMenu
                      active={activeModule}
                      onSelect={onSelectModule}
                      waiting={{ approvals: waitingApprovals }}
                    />
                  ) : null,
                notices: (
                  <RailNotices
                    unread={
                      (announcements.enabled ? announcements.items.length : 0) +
                      groupReplyNotices(replyNotices.notices).length
                    }
                    replies={(close) => (
                      <ReplyNoticeList
                        notices={replyNotices.notices}
                        onClearAll={() => void replyNotices.read().catch(() => undefined)}
                        onDismiss={(group) =>
                          void replyNotices.read(group.ids).catch(() => undefined)
                        }
                        onOpen={(group) => {
                          close();
                          void replyNotices.read(group.ids).catch(() => undefined);
                          openReplyNotice(group.latest);
                        }}
                      />
                    )}
                    onOpenActivity={() => setActivityOpen(true)}
                  >
                    <SidebarOnboardingChip
                      bots={bots}
                      navigate={navigate}
                      closeMobileSidebar={() => setMobileOpen(false)}
                    />
                    <PasskeyOffer />
                    <AnnouncementCard state={announcements} />
                    {freeUntil ? (
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="min-w-0 truncate">
                          <Trans>Free plan ends {day}</Trans>
                        </span>
                        {billing?.canManage ? (
                          <Button variant="outline" size="sm" onClick={showPlans}>
                            <Trans>Upgrade</Trans>
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </RailNotices>
                ),
              })
            : null}

          {!mini || isMobile ? (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-sidebar">
              <SidebarHeader
                mini={false}
                hideSearch={!isMobile && !mini}
                activityMode={activityMode}
                toggleActivityMode={toggleActivityMode}
                searchOpen={searchOpen}
                onSearch={() => {
                  if (searchOpen) {
                    setQuery("");
                    setSearchOpen(false);
                    return;
                  }
                  setSearchOpen(true);
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLInputElement>('input[name="sidebar-search"]')
                      ?.focus(),
                  );
                }}
                setBotsSidebarCollapsedPref={setCollapsedPref}
              />

              {!isMobile && !mini && !activityMode ? (
                <>
                  <SidebarWideSearch
                    query={query}
                    onQuery={(next) => {
                      setQuery(next);
                      setSearchOpen(next.length > 0);
                    }}
                    filterActive={wideTab === "unread"}
                    onToggleFilter={() => onWideTab?.(wideTab === "unread" ? "all" : "unread")}
                    createMenu={createMenu}
                    createOpen={wideCreateOpen}
                    onCreateOpenChange={setWideCreateOpen}
                  />
                  <SidebarWideTabs
                    tab={wideTab}
                    onTab={(next) => onWideTab?.(next)}
                    unreadCount={unreadCount}
                  />
                </>
              ) : null}

              {!(activityMode || ((searchOpen || query) && (isMobile || mini))) ? null : (
                <InputGroup
                  data-testid="sidebar-search"
                  className="mx-3 mb-2 w-auto rounded-none border border-border/60 bg-background text-muted-foreground focus-within:border-ring"
                >
                  <InputGroupAddon>
                    <Search size={15} strokeWidth={1.7} aria-hidden="true" />
                  </InputGroupAddon>
                  <InputGroupInput
                    value={activityMode ? activityFilters.query : query}
                    onChange={(e) => {
                      if (activityMode)
                        setActivityFilters({ ...activityFilters, query: e.target.value });
                      else setQuery(e.target.value);
                    }}
                    onKeyDown={(event) => {
                      if (
                        event.key !== "Escape" ||
                        event.nativeEvent.isComposing ||
                        event.keyCode === 229
                      )
                        return;
                      if (activityMode) {
                        setActivityFilters({ ...activityFilters, query: "" });
                        return;
                      }
                      setQuery("");
                      setSearchOpen(false);
                    }}
                    placeholder={activityMode ? t`Search runs` : t`Search`}
                    aria-label={activityMode ? t`Search runs` : t`Search`}
                    autoComplete="off"
                    name="sidebar-search"
                  />
                  {activityMode ? (
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        size="icon-sm"
                        aria-label={t`Filters`}
                        aria-expanded={activityFiltersExpanded}
                        aria-controls={activityFiltersId}
                        onClick={() => setActivityFiltersExpanded((expanded) => !expanded)}
                        className="relative rounded-lg"
                      >
                        <SlidersHorizontal size={15} aria-hidden="true" />
                        {activityFilterCount > 0 ? (
                          <span
                            data-testid="activity-filter-indicator"
                            aria-hidden="true"
                            className="absolute end-1 top-1 size-1.5 rounded-full bg-primary"
                          />
                        ) : null}
                      </InputGroupButton>
                    </InputGroupAddon>
                  ) : null}
                </InputGroup>
              )}

              <ModuleMenu
                active={activeModule}
                mini={false}
                onSelect={onSelectModule}
                waiting={{ approvals: waitingApprovals }}
              />

              <div className="rk-scroll scroll-fade-y scroll-fade-12 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2">
                {showSpaceSearch ? (
                  <SpaceSearchResults
                    hits={searchHits}
                    loading={searchLoading}
                    onSelect={(hit) => jumpToSearchHit(hit)}
                  />
                ) : activityMode ? (
                  <ActivityList
                    filters={activityFilters}
                    onFiltersChange={setActivityFilters}
                    filtersExpanded={activityFiltersExpanded}
                    filtersId={activityFiltersId}
                    onOpenRun={(run) => {
                      setMobileOpen(false);
                      if (run.groupId) navigate(`/app/g/${run.groupId}`);
                      else navigate(`/app/${run.botId}`);
                    }}
                  />
                ) : (
                  <>
                    {roster}
                    {archived}
                  </>
                )}
              </div>

              {/* Apps live in the rail footer; this pill stays only for the opt-in expanded panel. */}
              <div data-testid="sidebar-footer" className="shrink-0 px-3 pb-3 pt-1">
                <ConnectAppsPill logos={footerLogos} onIntegrations={openIntegrations} />
              </div>
            </div>
          ) : null}
        </div>
      </Sidebar>
      <ActivityDrawer
        open={activityOpen}
        onOpenChange={setActivityOpen}
        search={search}
        onOpenRun={(run) => {
          setMobileOpen(false);
          if (run.groupId) navigate(`/app/g/${run.groupId}`);
          else navigate(`/app/${run.botId}`);
        }}
        onOpenReply={(notice) => {
          setMobileOpen(false);
          openReplyNotice(notice);
        }}
      />
      {referral ? (
        <InviteDialog referral={referral} open={inviteOpen} onOpenChange={setInviteOpen} />
      ) : null}
    </>
  );
}
