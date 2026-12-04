// Copiado do OpenBot (SHA 526becc), traduzido de SolidJS para React linha a linha:
// - packages/ui/src/features/settings/NotificationMatrix.tsx (NotificationMatrix, ServerNotes, LevelSegments,
//   AddAgentMenu, MuteMenu, firstOtherLevel) -> um cartão por espaço; "agente" -> bot.
// - src/renderer/src/features/settings/SettingsNotificationsTab.tsx (seções "Sobre o que você é avisado" e
//   "Este navegador", notificação de teste).
// SlidingTabs -> SegmentedControl; DropdownMenu do Kobalte -> DropdownMenu do @althius/ui-web.
import type { NotificationLevel, NotificationSettings as Settings } from "@althius/contracts";
import { NOTIFICATION_LEVELS, NOTIFICATION_MUTE_CHOICES } from "@althius/contracts";
import {
  Badge,
  BotAvatar,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SegmentedControl,
  toast,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellOff, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { requestBrowserNotificationPermission } from "../lib/browser-notifications";
import { setNotificationLevels } from "../lib/notification-levels-store";
import { useSpaceQueries } from "../lib/query";
import { useSpaceRpc } from "../lib/space-rpc";
import { SettingsGroup, SettingsRow } from "./SettingsRows";

type Bot = Settings["bots"][number];
type PendingBotLevel = NotificationLevel | "space";

function firstOtherLevel(level: NotificationLevel): NotificationLevel {
  return level === "all" ? "needs-me" : "all";
}

function isLevel(value: string): value is NotificationLevel {
  return NOTIFICATION_LEVELS.some((level) => level === value);
}

function browserPermission(): NotificationPermission | "unsupported" {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

export function NotificationSettings({ spaceName }: { spaceName?: string | undefined }) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const options = queries.notifications.settings.queryOptions();
  const query = useQuery({ ...options, refetchOnMount: "always" });
  const settings = query.data;
  const [pendingSpace, setPendingSpace] = useState<NotificationLevel | null>(null);
  const [pendingBots, setPendingBots] = useState<Record<string, PendingBotLevel>>({});
  const [permission, setPermission] = useState(browserPermission);

  useEffect(() => setNotificationLevels(settings), [settings]);

  const name = spaceName || t`This space`;
  const spaceLevel: NotificationLevel = pendingSpace ?? settings?.level ?? "all";
  const botLevel = (bot: Bot): NotificationLevel | null => {
    const shown = pendingBots[bot.id];
    if (shown === "space") return null;
    return shown ?? bot.level;
  };

  function saved(next: Settings) {
    queryClient.setQueryData(options.queryKey, next);
    setNotificationLevels(next);
  }

  function showFailure() {
    toast.error(t`Could not change notifications`, {
      description: t`Could not save the setting. Try again.`,
    });
  }

  async function setSpaceLevel(level: NotificationLevel) {
    if (spaceLevel === level) return;
    setPendingSpace(level);
    try {
      saved(await rpc.notifications.setLevel({ level }));
    } catch {
      showFailure();
    } finally {
      setPendingSpace((shown) => (shown === level ? null : shown));
    }
  }

  async function setBotLevel(bot: Bot, level: NotificationLevel | null) {
    if (botLevel(bot) === level) return;
    const shown: PendingBotLevel = level ?? "space";
    setPendingBots((state) => ({ ...state, [bot.id]: shown }));
    try {
      saved(await rpc.notifications.setBotLevel({ botId: bot.id, level }));
    } catch {
      showFailure();
    } finally {
      setPendingBots((state) => {
        if (state[bot.id] !== shown) return state;
        const { [bot.id]: _done, ...rest } = state;
        return rest;
      });
    }
  }

  function runMute(action: () => Promise<Settings>) {
    void action().then(saved, showFailure);
  }

  async function allowBrowser() {
    const next = await requestBrowserNotificationPermission();
    if (next) setPermission(next);
  }

  function sendTest() {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") {
      toast.error(t`Could not show a notification.`);
      return;
    }
    new Notification(t`Althius`, { body: t`Notifications are working.` });
  }

  const bots = settings?.bots ?? [];
  const botsOpen = spaceLevel !== "nothing";
  const ownLevels = bots.filter((bot) => botLevel(bot) !== null);
  const spaceLevelBots = bots.filter((bot) => botLevel(bot) === null);
  const levelOptions = [
    { value: "all", label: t`All` },
    { value: "needs-me", label: t`If needed` },
    { value: "nothing", label: t`Nothing` },
  ];

  return (
    <div className="space-y-6" data-testid="notification-settings">
      <SettingsGroup
        title={
          <span className="inline-flex items-center gap-2">
            {t`What you are notified about`}
            <Badge variant="secondary" className="text-[11px] font-normal">
              {t`All my devices`}
            </Badge>
          </span>
        }
      >
        <div className="px-4 py-3" data-testid="notification-matrix-space">
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <div className="min-w-0">
              <div className="text-[14px] leading-5 text-foreground">{name}</div>
              <SpaceNotes settings={settings} failed={query.isError} loading={query.isPending} />
            </div>
            <div className="flex items-center gap-2">
              {query.isError ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void query.refetch()}
                >
                  {t`Try again`}
                </Button>
              ) : null}
              <MuteMenu
                name={name}
                muted={Boolean(settings?.muted)}
                disabled={!settings}
                onMute={(durationMs) => runMute(() => rpc.notifications.mute({ durationMs }))}
                onUnmute={() => runMute(() => rpc.notifications.unmute())}
              />
              <SegmentedControl
                label={t`Notifications of ${name}`}
                options={levelOptions}
                value={spaceLevel}
                onValueChange={(value) => {
                  if (isLevel(value) && settings) void setSpaceLevel(value);
                }}
              />
            </div>
          </div>
          <p className="mt-2 text-[13px] leading-[18px] text-muted-foreground">
            {t`All: every reply. If needed: only when a bot asks you something or waits for your approval. Nothing: no notifications.`}
          </p>
        </div>
        {settings && botsOpen
          ? ownLevels.map((bot) => (
              <div
                key={bot.id}
                className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2"
                data-testid="notification-matrix-bot"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <BotAvatar
                    avatarSet={bot.avatarSet}
                    color={bot.color}
                    identity={bot.id}
                    size={28}
                  />
                  <span className="truncate text-[14px] leading-5 text-foreground">{bot.name}</span>
                </div>
                <div className="flex items-center gap-1">
                  <SegmentedControl
                    label={t`Notifications of ${bot.name}`}
                    options={levelOptions}
                    value={botLevel(bot) ?? spaceLevel}
                    onValueChange={(value) => {
                      if (isLevel(value)) void setBotLevel(bot, value);
                    }}
                  />
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t`Use the level of ${name} for ${bot.name}`}
                    onClick={() => void setBotLevel(bot, null)}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))
          : null}
        {settings && botsOpen && spaceLevelBots.length > 0 ? (
          <AddBotMenu
            bots={spaceLevelBots}
            another={ownLevels.length > 0}
            onChoose={(bot) => void setBotLevel(bot, firstOtherLevel(spaceLevel))}
          />
        ) : null}
      </SettingsGroup>

      <SettingsGroup title={t`This browser`}>
        <SettingsRow
          label={t`Browser notifications`}
          control={
            permission === "granted" ? (
              <span className="text-[13px] text-muted-foreground">{t`Allowed`}</span>
            ) : permission === "default" ? (
              <Button type="button" size="sm" variant="outline" onClick={() => void allowBrowser()}>
                {t`Allow`}
              </Button>
            ) : (
              <span className="text-[13px] text-muted-foreground">
                {permission === "denied" ? t`Blocked in the browser` : t`Not supported`}
              </span>
            )
          }
        >
          <p className="mt-1 text-[13px] leading-[18px] text-muted-foreground">
            {permission === "denied"
              ? t`Allow notifications for this site in your browser settings to be notified here.`
              : t`Show a notification when a bot needs your attention and this tab is not in view.`}
          </p>
        </SettingsRow>
        <SettingsRow
          label={t`Test notification`}
          control={
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={permission !== "granted"}
              onClick={sendTest}
            >
              {t`Send test`}
            </Button>
          }
        />
      </SettingsGroup>
    </div>
  );
}

function SpaceNotes({
  settings,
  failed,
  loading,
}: {
  settings: Settings | undefined;
  failed: boolean;
  loading: boolean;
}) {
  const { t, i18n } = useLingui();
  const notes: string[] = [];
  if (settings?.muted) {
    notes.push(
      settings.mutedUntil
        ? t`Muted until ${i18n.date(new Date(settings.mutedUntil), { timeStyle: "short" })}`
        : t`Muted`,
    );
  }
  if (loading) notes.push(t`Loading bots…`);
  if (failed) notes.push(t`Could not load the bots of this space.`);
  if (notes.length === 0) return null;
  return (
    <p className="text-[13px] leading-[18px] text-muted-foreground" aria-live="polite">
      {notes.join(" · ")}
    </p>
  );
}

function AddBotMenu({
  bots,
  another,
  onChoose,
}: {
  bots: readonly Bot[];
  another: boolean;
  onChoose: (bot: Bot) => void;
}) {
  const { t } = useLingui();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            data-testid="notification-matrix-add"
            className="flex w-full items-center gap-4 px-4 py-3 text-start text-[14px] font-medium leading-5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-1 data-[popup-open]:bg-accent"
          >
            <span className="inline-flex size-7 flex-none items-center justify-center rounded-md border border-dashed border-border">
              <Plus className="size-4" aria-hidden="true" />
            </span>
            <span>{another ? t`Choose another bot` : t`Choose for one bot`}</span>
          </button>
        }
      />
      <DropdownMenuContent align="start">
        {bots.map((bot) => (
          <DropdownMenuItem key={bot.id} onClick={() => onChoose(bot)}>
            <BotAvatar avatarSet={bot.avatarSet} color={bot.color} identity={bot.id} size={20} />
            <span>{bot.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MuteMenu({
  name,
  muted,
  disabled,
  onMute,
  onUnmute,
}: {
  name: string;
  muted: boolean;
  disabled: boolean;
  onMute: (durationMs: number | null) => void;
  onUnmute: () => void;
}) {
  const { t } = useLingui();
  const labels: Record<(typeof NOTIFICATION_MUTE_CHOICES)[number]["id"], string> = {
    "15m": t`For 15 minutes`,
    "1h": t`For 1 hour`,
    "3h": t`For 3 hours`,
    "8h": t`For 8 hours`,
    "24h": t`For 24 hours`,
    untilTurnedOn: t`Until I turn it back on`,
  };
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={t`Mute options of ${name}`}
            data-testid="notification-mute"
          />
        }
      >
        {muted ? <BellOff aria-hidden="true" /> : <Bell aria-hidden="true" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {muted ? (
          <>
            <DropdownMenuItem onClick={onUnmute}>
              <Bell className="size-4" aria-hidden="true" />
              <span>{t`Turn notifications back on`}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        ) : null}
        {NOTIFICATION_MUTE_CHOICES.map((choice) => (
          <DropdownMenuItem key={choice.id} onClick={() => onMute(choice.durationMs ?? null)}>
            <span>{labels[choice.id]}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
