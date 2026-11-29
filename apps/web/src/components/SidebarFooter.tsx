import type { NavLink } from "@althius/contracts";
import { AlthiusLogo, Button, Popover, PopoverContent, PopoverTrigger } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  Bell,
  BookOpen,
  CalendarCheck,
  CaretRight,
  DownloadSimple,
  FolderOpen,
  Gauge,
  Gear,
  Globe,
  Kanban,
  LinkSimple,
  Monitor,
  Network,
  Plug,
  Scroll,
  ShieldCheck,
  SignOut,
  User,
  UserPlus,
} from "@phosphor-icons/react";
import type { KeyboardEvent, ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import type { AppearancePreference } from "../lib/ui-appearance";
import { getUiAppearancePreference, setUiAppearance } from "../lib/ui-appearance";
import { AppearancePicker } from "./AppearancePicker";
import { useSidebarUpdate } from "./DesktopUpdates";
import { IconTooltip } from "./IconTooltip";
import { ConnectorMark } from "./scribble/connector-mark";

const FOOTER_MARKS = [
  { slug: "claude", name: "Claude" },
  { slug: "chatgpt", name: "ChatGPT" },
  { slug: "grok", name: "Grok" },
] as const;

const FOOTER_FAN = [
  "group-hover/apps:-translate-x-[3px] group-hover/apps:-rotate-[8deg] group-focus-visible/apps:-translate-x-[3px] group-focus-visible/apps:-rotate-[8deg]",
  "",
  "group-hover/apps:translate-x-[3px] group-hover/apps:rotate-[8deg] group-focus-visible/apps:translate-x-[3px] group-focus-visible/apps:rotate-[8deg]",
] as const;

type AccountMenuProps = {
  mini?: boolean;
  name: string;
  initials: string | null;
  image?: string | null;
  email?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onIntegrations: () => void;
  onSkills: () => void;
  onBoard?: () => void;
  onPublishedApps?: () => void;
  onTeamMap?: () => void;
  onAutomations?: () => void;
  onScreens?: () => void;
  onAnnouncements?: () => void;
  onComputerSettings?: () => void;
  /** Deployment-admin console: API keys, credits and access. Hidden unless the person is an operator. */
  onOperator?: () => void;
  links?: NavLink[];
  onLink?: (link: NavLink) => void;
  onArtifacts: () => void;
  onSettings: () => void;
  onUsage: () => void;
  onHelp: () => void;
  onInvite?: () => void;
  onLogOut: () => void;
  signingOut: boolean;
  logOutError: string | null;
  popoverSide?: "top" | "right";
  popoverAlign?: "start" | "end";
};

type Props = AccountMenuProps & {
  logos?: Array<{ name: string; logo?: string | null }>;
};

// Marks are 24px wide, overlap by 2px, and need 2px for the outer ring.
export function sidebarMarkCount(availableWidth: number) {
  return Math.max(0, Math.min(3, Math.floor((availableWidth - 26) / 22) + 1));
}

/** Light, dark or system, saved and applied at once, the same choice Settings offers. */
function FooterAppearance() {
  const [appearance, setAppearance] = useState<AppearancePreference>(() =>
    getUiAppearancePreference(),
  );
  return (
    <div className="px-1.5 py-1">
      <AppearancePicker
        value={appearance}
        onChange={(next) => {
          setAppearance(next);
          setUiAppearance(next);
        }}
      />
    </div>
  );
}

function AccountMenuRow({
  icon,
  label,
  trailing,
  disabled,
  testId,
  ariaLabel,
  onClick,
}: {
  icon: ReactNode;
  label: ReactNode;
  trailing?: ReactNode;
  disabled?: boolean;
  testId?: string;
  ariaLabel?: string;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      data-testid={testId}
      data-account-menu-row="true"
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      className="h-9 w-full justify-start gap-2.5 rounded-md px-2.5 text-[14px] font-normal text-foreground hover:bg-foreground/[0.06]"
    >
      <span className="shrink-0 text-muted-foreground" aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate text-start">{label}</span>
      {trailing ? (
        <span className="shrink-0 text-muted-foreground" aria-hidden="true">
          {trailing}
        </span>
      ) : null}
    </Button>
  );
}

export function AccountMenu({
  mini = false,
  name,
  initials,
  image,
  email,
  open,
  onOpenChange,
  onIntegrations,
  onSkills,
  onBoard,
  onPublishedApps,
  onTeamMap,
  onAutomations,
  onScreens,
  onAnnouncements,
  onComputerSettings,
  onOperator,
  links = [],
  onLink,
  onArtifacts,
  onSettings,
  onUsage,
  onHelp,
  onInvite,
  onLogOut,
  signingOut,
  logOutError,
  popoverSide = "right",
  popoverAlign = "end",
}: AccountMenuProps) {
  const { t } = useLingui();
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const container = contentRef.current;
    if (!container) return;
    const rows = [
      ...container.querySelectorAll<HTMLButtonElement>(
        "button:not([disabled]):not([aria-hidden='true'])",
      ),
    ];
    if (rows.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const idx = rows.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        event.key === "ArrowDown"
          ? rows[(idx + 1) % rows.length]
          : rows[(idx - 1 + rows.length) % rows.length];
      next?.focus();
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const needle = event.key.toLowerCase();
      const match = rows.find((el) => el.textContent?.trim().toLowerCase().startsWith(needle));
      if (match) {
        event.preventDefault();
        match.focus();
      }
    }
  }

  const hasSecondaryGroup = Boolean(
    onAutomations ||
      onTeamMap ||
      onScreens ||
      onBoard ||
      onPublishedApps ||
      links.length > 0 ||
      mini,
  );

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        data-testid="user-menu-trigger"
        aria-label={t`Account menu for ${name}`}
        className="focus-brand grid size-9 shrink-0 place-items-center overflow-hidden rounded-full border border-border/60 bg-sidebar-accent text-sm font-medium text-foreground outline-none hover:border-foreground/30"
      >
        {image && failedImage !== image ? (
          <img
            src={image}
            alt=""
            className="size-full object-cover"
            onError={() => setFailedImage(image)}
          />
        ) : initials ? (
          initials
        ) : (
          <User size={18} aria-hidden="true" />
        )}
      </PopoverTrigger>
      {open ? (
        <PopoverContent
          ref={contentRef}
          side={popoverSide}
          sideOffset={10}
          align={popoverAlign}
          onKeyDown={handleMenuKeyDown}
          className="max-h-(--available-height) w-[300px] max-w-[calc(100vw-69px)] gap-0 overflow-y-auto rounded-xl border border-border/60 bg-panel p-1.5 shadow-lg *:shrink-0 data-closed:animate-none"
        >
          <div aria-hidden="true" className="flex items-center px-2.5 pt-1.5 pb-2.5">
            <AlthiusLogo className="h-4 w-auto text-foreground/80" />
          </div>
          <button
            type="button"
            data-testid="account-menu-header"
            onClick={onSettings}
            className="focus-brand mb-1 flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start transition-colors hover:bg-foreground/[0.06]"
          >
            <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full border border-border/60 bg-muted text-xs font-medium text-foreground">
              {image && failedImage !== image ? (
                <img src={image} alt="" className="size-full object-cover" />
              ) : initials ? (
                initials
              ) : (
                <User size={15} aria-hidden="true" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium text-foreground">{name}</span>
              {email && email !== name ? (
                <span className="block truncate text-[12px] text-muted-foreground">{email}</span>
              ) : null}
            </span>
            <CaretRight size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>

          <div className="mx-2 my-1 border-t border-border/50" />

          <FooterAppearance />

          <AccountMenuRow
            icon={<Gear size={18} weight="regular" />}
            label={<Trans>Settings</Trans>}
            ariaLabel={t`Settings`}
            onClick={onSettings}
          />
          {onComputerSettings ? (
            <AccountMenuRow
              icon={<Monitor size={18} weight="regular" />}
              label={<Trans>Computer</Trans>}
              onClick={onComputerSettings}
            />
          ) : null}
          {onOperator ? (
            <AccountMenuRow
              testId="operator-nav"
              icon={<ShieldCheck size={18} weight="regular" />}
              label={<Trans>Operator</Trans>}
              onClick={onOperator}
            />
          ) : null}

          <div className="mx-2 my-1 border-t border-border/50" />

          {hasSecondaryGroup ? (
            <>
              {onAutomations ? (
                <AccountMenuRow
                  testId="automations-nav"
                  icon={<CalendarCheck size={18} weight="regular" />}
                  label={<Trans>Automations</Trans>}
                  onClick={onAutomations}
                />
              ) : null}
              {onTeamMap ? (
                <AccountMenuRow
                  testId="team-map-nav"
                  icon={<Network size={18} weight="regular" />}
                  label={<Trans>Team map</Trans>}
                  onClick={onTeamMap}
                />
              ) : null}
              {onScreens ? (
                <AccountMenuRow
                  testId="screens-nav"
                  icon={<Monitor size={18} weight="regular" />}
                  label={<Trans>Screens</Trans>}
                  onClick={onScreens}
                />
              ) : null}
            </>
          ) : null}

          {mini ? (
            <AccountMenuRow
              icon={<Plug size={18} weight="regular" />}
              label={<Trans>Connect apps</Trans>}
              onClick={onIntegrations}
            />
          ) : null}
          <AccountMenuRow
            icon={<Scroll size={18} weight="regular" />}
            label={<Trans>Skills</Trans>}
            onClick={onSkills}
          />
          <AccountMenuRow
            icon={<FolderOpen size={18} weight="regular" />}
            label={<Trans>Artifacts</Trans>}
            onClick={onArtifacts}
          />
          {onBoard ? (
            <AccountMenuRow
              icon={<Kanban size={18} weight="regular" />}
              label={<Trans>Board</Trans>}
              onClick={onBoard}
            />
          ) : null}
          {onPublishedApps ? (
            <AccountMenuRow
              icon={<Globe size={18} weight="regular" />}
              label={<Trans>Published apps</Trans>}
              onClick={onPublishedApps}
            />
          ) : null}
          {links.map((link) => (
            <AccountMenuRow
              key={link.id}
              icon={<LinkSimple size={18} weight="regular" />}
              label={link.label}
              onClick={() => onLink?.(link)}
            />
          ))}

          <div className="mx-2 my-1 border-t border-border/50" />

          {onAnnouncements ? (
            <AccountMenuRow
              icon={<Bell size={18} weight="regular" />}
              label={<Trans>Updates</Trans>}
              onClick={onAnnouncements}
            />
          ) : null}
          <AccountMenuRow
            icon={<Gauge size={18} weight="regular" />}
            label={<Trans>Usage</Trans>}
            onClick={onUsage}
          />
          <AccountMenuRow
            icon={<BookOpen size={18} weight="regular" />}
            label={<Trans>Help</Trans>}
            trailing={<CaretRight size={14} />}
            onClick={() => {
              onOpenChange(false);
              onHelp();
            }}
          />

          {onInvite ? (
            <>
              <div className="mx-2 my-1 border-t border-border/50" />
              <AccountMenuRow
                icon={<UserPlus size={18} weight="regular" />}
                label={<Trans>Invite friends</Trans>}
                onClick={onInvite}
              />
            </>
          ) : null}

          <div className="mx-2 my-1 border-t border-border/50" />

          <AccountMenuRow
            icon={<SignOut size={18} weight="regular" />}
            label={<Trans>Log out</Trans>}
            disabled={signingOut}
            onClick={onLogOut}
          />
          {logOutError ? (
            <p role="alert" className="px-2.5 pt-1 pb-2 text-[13px] text-destructive">
              {logOutError}
            </p>
          ) : null}
        </PopoverContent>
      ) : null}
    </Popover>
  );
}

export function ConnectAppsPill({
  logos = [],
  onIntegrations,
  compact = false,
}: {
  logos?: Array<{ name: string; logo?: string | null }>;
  onIntegrations: () => void;
  compact?: boolean;
}) {
  void logos;
  const { t } = useLingui();
  const update = useSidebarUpdate();
  const pillRef = useRef<HTMLButtonElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const [markCount, setMarkCount] = useState(3);
  useLayoutEffect(() => {
    const pill = pillRef.current;
    const label = labelRef.current;
    if (!pill || !label || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const style = getComputedStyle(pill);
      const available =
        pill.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight) -
        label.scrollWidth -
        Number.parseFloat(style.columnGap);
      setMarkCount(sidebarMarkCount(available));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(pill);
    observer.observe(label);
    measure();
    return () => observer.disconnect();
  }, [compact]);

  return (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        ref={pillRef}
        onClick={onIntegrations}
        className="group/apps h-9 min-w-0 flex-1 justify-between rounded-full border-border/60 bg-sidebar-accent px-4 text-[14px] hover:border-foreground/30 hover:bg-sidebar-accent"
      >
        <span ref={labelRef} className="min-w-0 truncate">
          <Trans>Connect apps</Trans>
        </span>
        {markCount > 0 ? (
          <span
            aria-hidden="true"
            data-app-faces=""
            className="flex shrink-0 items-center gap-1 opacity-70 transition-opacity duration-150 group-hover/apps:opacity-100 group-focus-visible/apps:opacity-100 motion-reduce:transition-none"
          >
            {FOOTER_MARKS.slice(0, markCount).map((mark, index, shown) => (
              <span
                key={mark.slug}
                data-app-face={mark.slug}
                className={`inline-flex size-5 shrink-0 items-center justify-center transition-transform duration-150 motion-reduce:transform-none motion-reduce:transition-none ${shown.length > 1 ? FOOTER_FAN[index === 0 ? 0 : index === shown.length - 1 ? 2 : 1] : ""}`}
              >
                <ConnectorMark name={mark.name} slug={mark.slug} size={20} />
              </span>
            ))}
          </span>
        ) : null}
      </Button>
      {update.available ? (
        <IconTooltip label={t`Install update`}>
          <Button
            size="icon-lg"
            className="rounded-full"
            aria-label={t`Install update`}
            disabled={update.busy}
            onClick={update.install}
          >
            <DownloadSimple aria-hidden="true" />
          </Button>
        </IconTooltip>
      ) : null}
    </div>
  );
}

export function SidebarFooter({ mini = false, logos = [], ...accountProps }: Props) {
  return (
    <div
      data-testid="sidebar-footer"
      className={`flex shrink-0 items-center gap-2 bg-transparent ${mini ? "flex-col px-1 py-2" : "px-2.5 py-3"}`}
    >
      <AccountMenu mini={mini} popoverSide="top" popoverAlign="start" {...accountProps} />
      {!mini ? (
        <ConnectAppsPill logos={logos} onIntegrations={accountProps.onIntegrations} />
      ) : null}
    </div>
  );
}
