import type {
  AccountSecurity,
  ComputerStatus,
  PlatformCreditsSummary,
  UsageSummary,
} from "@althius/contracts";
import { PLATFORM_CREDIT_TIME_ZONE } from "@althius/contracts";
import {
  accountDisplay,
  displayName,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "@althius/core";
import {
  Button,
  Field,
  FieldLabel,
  Input,
  Label,
  Meter,
  MeterIndicator,
  MeterTrack,
  NativeSelect,
  NativeSelectOption,
  OptionSelect,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
} from "@althius/ui-web";
import { Disclosure } from "@althius/ui-web/components/ui/disclosure";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@althius/ui-web/components/ui/table";
import { Trans, useLingui } from "@lingui/react/macro";
import type { RefObject } from "react";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { AccountAccess } from "../components/AccountAccess";
import { AccountDataSettings } from "../components/AccountDataSettings";
import { AppearancePicker } from "../components/AppearancePicker";
import { SuccessPop } from "../components/ai/primitives";
import { ComputerDeviceSettings } from "../components/ComputerDeviceSettings";
import { ComputerMaintenanceActions } from "../components/ComputerMaintenanceActions";
import { ComputerModeCard } from "../components/ComputerModeCard";
import {
  ComputersUnavailableHint,
  computersAreUnavailable,
} from "../components/ComputersUnavailableHint";
import { CreditLedgerCard } from "../components/CreditLedgerCard";
import { DesktopUpdateSection } from "../components/DesktopUpdates";
import { InfoTooltip } from "../components/InfoTooltip";
import { PasskeySettings } from "../components/PasskeySettings";
import { SettingsGroup, SettingsRow } from "../components/SettingsRows";
import { SettingsSectionHeading } from "../components/SettingsSectionHeading";
import { TrustedLinkSitesSettings } from "../components/TrustedLinkSitesSettings";
import { authClient } from "../lib/auth";
import type { BotsSidebarDensity } from "../lib/bots-sidebar-density-pref";
import {
  getBotsSidebarDensity,
  setBotsSidebarDensity,
  subscribeBotsSidebarDensity,
} from "../lib/bots-sidebar-density-pref";
import {
  getComposerEnterToSend,
  setComposerEnterToSend,
  subscribeComposerEnterToSend,
} from "../lib/composer-enter-to-send-pref";
import { computerModeFor } from "../lib/computer-sandbox";
import { useAfterFirstFrame, useCountUp } from "../lib/count-up";
import type { CreditLedgerView } from "../lib/credit-ledger";
import { getActiveUiLocale, setUiLocale } from "../lib/i18n";
import { localTimezone, sameTimeZone, timezoneOptions } from "../lib/local-timezone";
import { neutralProductLabel } from "../lib/localized-provider-hint";
import { getNoticeSoundEnabled, setNoticeSoundEnabled } from "../lib/notice-sound";
import { usePasskeysSupported } from "../lib/passkeys";
import {
  getRemoteImagesPreference,
  setRemoteImagesPreference,
} from "../lib/remote-images-preference";
import {
  getResponseStreamingPreference,
  setResponseStreamingPreference,
} from "../lib/response-streaming";
import { rpc } from "../lib/rpc";
import {
  getToolActivityPreference,
  setToolActivityPreference,
} from "../lib/tool-activity-preference";
import type { AppearancePreference } from "../lib/ui-appearance";
import { getUiAppearancePreference, setUiAppearance } from "../lib/ui-appearance";
import type { UiLocale } from "../lib/ui-locale";
import { UI_LOCALE_LABELS, UI_LOCALES } from "../lib/ui-locale";
import { authErrorText } from "../lib/user-error";
import { ProfilePhotoRow } from "./ProfilePhotoRow";

export type SettingsGeneralProps = {
  email?: string | null;
  name: string;
  image?: string | null;
  onNameSaved?: () => Promise<void>;
  /** The user's saved IANA timezone, or null before one is set. */
  timezone?: string | null;
  onTimezoneChange?: (timezone: string) => Promise<void>;
  onAccountImported?: () => Promise<void>;
  onImportAgent?: () => void;
};

/**
 * Copiado do OpenBot: packages/ui/src/features/settings/SettingsProfileTab.tsx (profile-hero, seção de conta)
 * traduzido para React. A pessoa no topo; abaixo, nome, foto e idioma.
 */
export function ProfileSettingsPanel({
  email,
  name,
  image,
  onNameSaved,
}: Pick<SettingsGeneralProps, "email" | "name" | "image" | "onNameSaved">) {
  const { t } = useLingui();
  const account = accountDisplay({ name, email }, t`You`);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [namePending, setNamePending] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const nameId = useId();

  async function saveName() {
    const nextName = nameDraft.trim();
    if (namePending || !nextName || nextName.length > 80) return;
    if (!displayName(nextName, "")) {
      setNameError(t`Could not update name`);
      return;
    }
    // Nothing to save, so close without a request that could only fail.
    if (nextName === (account.label === email ? "" : displayName(name, ""))) {
      setNameError(null);
      setEditingName(false);
      return;
    }
    setNamePending(true);
    setNameError(null);
    try {
      const result = await authClient.updateUser({ name: nextName });
      if (result.error) {
        setNameError(authErrorText(result.error, t`Could not update name`));
        return;
      }
      setEditingName(false);
      void Promise.resolve()
        .then(() => onNameSaved?.())
        .catch(() => undefined);
    } catch {
      setNameError(t`Could not update name`);
    } finally {
      setNamePending(false);
    }
  }

  const [locale, setLocale] = useState<UiLocale>(() => getActiveUiLocale());
  const localeRequestRef = useRef(0);

  function chooseLocale(next: UiLocale) {
    if (next === locale) return;
    const requestId = ++localeRequestRef.current;
    setLocale(next);
    void setUiLocale(next).then((activated) => {
      if (requestId !== localeRequestRef.current) return;
      setLocale(activated);
    });
  }

  return (
    <div className="space-y-8" data-testid="profile-settings">
      <section className="flex items-center gap-3" aria-label={t`Your profile`}>
        <ProfileHeroAvatar image={image} label={account.label} />
        <div className="min-w-0">
          <h3 className="truncate text-[20px] leading-7 font-semibold text-foreground">
            {account.label}
          </h3>
          {email && account.label !== email ? (
            <p className="truncate text-[13px] text-muted-foreground">{email}</p>
          ) : null}
        </div>
      </section>

      <SettingsGroup title={<Trans>Account</Trans>} data-testid="account-card">
        {editingName ? (
          <form
            className="space-y-3 px-4 py-4"
            onSubmit={(event) => {
              event.preventDefault();
              void saveName();
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                if (!namePending) setEditingName(false);
              }
            }}
          >
            <Field>
              <FieldLabel htmlFor={nameId}>
                <Trans>Name</Trans>
              </FieldLabel>
              <Input
                id={nameId}
                autoComplete="name"
                autoFocus
                maxLength={80}
                value={nameDraft}
                disabled={namePending}
                onChange={(event) => {
                  setNameDraft(event.target.value);
                  setNameError(null);
                }}
              />
            </Field>
            {nameError ? (
              <p role="alert" className="text-[12.5px] text-destructive">
                {nameError}
              </p>
            ) : null}
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={namePending || !nameDraft.trim()}>
                <Trans>Save</Trans>
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={namePending}
                onClick={() => setEditingName(false)}
              >
                <Trans>Cancel</Trans>
              </Button>
            </div>
          </form>
        ) : (
          <SettingsRow
            label={
              <>
                <p className="break-words">{account.label}</p>
                {email && account.label !== email ? (
                  <p className="mt-0.5 break-words text-[13px] text-muted-foreground">{email}</p>
                ) : null}
              </>
            }
            control={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setNameDraft(account.label === email ? "" : displayName(name, ""));
                  setNameError(null);
                  setEditingName(true);
                }}
              >
                <Trans>Edit</Trans>
              </Button>
            }
          />
        )}
        <ProfilePhotoRow image={image} onSaved={onNameSaved} />
      </SettingsGroup>

      <SettingsGroup data-testid="profile-language">
        <SettingsRow
          label={<Trans>Language</Trans>}
          control={<UiLocalePicker value={locale} onChange={chooseLocale} />}
        />
      </SettingsGroup>
    </div>
  );
}

/** OpenBot UserAvatar in the profile hero: the photo, or the first letter of the name. */
function ProfileHeroAvatar({ image, label }: { image?: string | null; label: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-14 flex-none place-items-center overflow-hidden rounded-full bg-accent text-[18px] font-semibold text-accent-foreground"
    >
      {image ? (
        <img src={image} alt="" className="size-full object-cover" />
      ) : (
        (label.trim()[0] ?? "?").toUpperCase()
      )}
    </span>
  );
}

export function GeneralSettingsPanels({
  email,
  timezone = null,
  onTimezoneChange,
  onAccountImported,
  onImportAgent,
}: SettingsGeneralProps) {
  const { t } = useLingui();
  const [accountSecurity, setAccountSecurity] = useState<AccountSecurity | null>(null);
  const [appearance, setAppearance] = useState<AppearancePreference>(() =>
    getUiAppearancePreference(),
  );
  const sidebarDensity = useSyncExternalStore(
    subscribeBotsSidebarDensity,
    getBotsSidebarDensity,
    () => "comfortable",
  );
  const sidebarDensityLabelId = useId();
  const [streamReplies, setStreamReplies] = useState(
    () => getResponseStreamingPreference() === "on",
  );
  const streamRepliesId = useId();
  const [showToolActivity, setShowToolActivity] = useState(
    () => getToolActivityPreference() === "on",
  );
  const showToolActivityId = useId();
  const enterToSend = useSyncExternalStore(
    subscribeComposerEnterToSend,
    getComposerEnterToSend,
    () => false,
  );
  const enterToSendId = useId();
  const [loadRemoteImages, setLoadRemoteImages] = useState(
    () => getRemoteImagesPreference() === "on",
  );
  const loadRemoteImagesId = useId();
  const [noticeSound, setNoticeSound] = useState(getNoticeSoundEnabled);
  const noticeSoundId = useId();
  const timezoneId = useId();
  const showPassword = Boolean(
    accountSecurity?.hasPassword && accountSecurity.passwordChangeEnabled !== false,
  );
  const showSetPassword = Boolean(
    email &&
      accountSecurity &&
      !accountSecurity.hasPassword &&
      accountSecurity.passwordChangeEnabled !== false,
  );
  const passkeysSupported = usePasskeysSupported();
  const [timezonePending, setTimezonePending] = useState(false);
  const [timezoneError, setTimezoneError] = useState<string | null>(null);
  const deviceTimezone = localTimezone();

  async function chooseTimezone(next: string) {
    if (!onTimezoneChange || timezonePending || next === timezone) return;
    setTimezonePending(true);
    setTimezoneError(null);
    try {
      await onTimezoneChange(next);
    } catch {
      setTimezoneError(t`Couldn't update your timezone`);
    } finally {
      setTimezonePending(false);
    }
  }

  return (
    <div className="space-y-8">
      <SettingsGroup title={<Trans>Preferences</Trans>}>
        <SettingsRow
          label={<Trans>Appearance</Trans>}
          control={
            <AppearancePicker
              value={appearance}
              onChange={(next) => {
                setAppearance(next);
                setUiAppearance(next);
              }}
            />
          }
        />
        <SettingsRow
          label={
            <span id={sidebarDensityLabelId}>
              <Trans>Sidebar density</Trans>
            </span>
          }
          control={
            <ToggleGroup
              aria-labelledby={sidebarDensityLabelId}
              data-testid="bots-sidebar-density-select"
              value={[sidebarDensity]}
              onValueChange={([next]) => {
                if (next) setBotsSidebarDensity(next as BotsSidebarDensity);
              }}
              spacing={1}
              className="grid min-w-0 grid-cols-2 rounded-lg bg-muted p-1"
            >
              <ToggleGroupItem
                value="comfortable"
                data-testid="bots-sidebar-density-comfortable"
                className="text-[13px] aria-pressed:bg-background aria-pressed:shadow-sm"
              >
                <Trans>Comfortable</Trans>
              </ToggleGroupItem>
              <ToggleGroupItem
                value="compact"
                data-testid="bots-sidebar-density-compact"
                className="text-[13px] aria-pressed:bg-background aria-pressed:shadow-sm"
              >
                <Trans>Compact</Trans>
              </ToggleGroupItem>
            </ToggleGroup>
          }
        />
        {onTimezoneChange ? (
          <div data-testid="timezone-settings">
            <SettingsRow
              label={
                <span id={timezoneId}>
                  <Trans>Timezone</Trans>
                </span>
              }
              control={
                <NativeSelect
                  aria-labelledby={timezoneId}
                  data-testid="timezone-select"
                  value={timezone ?? deviceTimezone}
                  disabled={timezonePending}
                  onChange={(event) => void chooseTimezone(event.target.value)}
                  className="w-56 max-w-full"
                >
                  {timezoneOptions(timezone ?? deviceTimezone).map((zone) => (
                    <NativeSelectOption key={zone} value={zone}>
                      {zone.replaceAll("_", " ")}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              }
            >
              {!timezone || !sameTimeZone(timezone, deviceTimezone) ? (
                <div className="mt-2 flex justify-end">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-auto max-w-full py-1.5 text-left whitespace-normal"
                    disabled={timezonePending}
                    data-testid="timezone-use-device"
                    onClick={() => void chooseTimezone(deviceTimezone)}
                  >
                    <Trans comment="Switches the saved timezone to this device's, e.g. 'Use Pacific/Auckland'">
                      Use {deviceTimezone.replaceAll("_", " ")}
                    </Trans>
                  </Button>
                </div>
              ) : null}
              {timezoneError ? (
                <p role="alert" className="mt-2 text-right text-[12.5px] text-destructive">
                  {timezoneError}
                </p>
              ) : null}
            </SettingsRow>
          </div>
        ) : null}
      </SettingsGroup>

      <Disclosure
        data-testid="advanced-settings"
        className="group ui-card"
        summary={<Trans>Advanced</Trans>}
        summaryClassName="w-full flex items-center justify-between gap-4 px-4 py-3 text-[14px] text-foreground"
      >
        <div className="ui-card-rows border-t border-border">
          <SettingsRow
            label={
              <Label htmlFor={enterToSendId} className="text-[14px] font-normal text-foreground">
                <Trans>Send with Enter</Trans>
              </Label>
            }
            control={
              <Switch
                id={enterToSendId}
                data-testid="composer-enter-to-send-toggle"
                checked={enterToSend}
                onCheckedChange={(checked) => setComposerEnterToSend(checked)}
              />
            }
          />
          <SettingsRow
            label={
              <Label htmlFor={streamRepliesId} className="text-[14px] font-normal text-foreground">
                <Trans>Stream replies</Trans>
              </Label>
            }
            control={
              <Switch
                id={streamRepliesId}
                data-testid="response-streaming-toggle"
                checked={streamReplies}
                onCheckedChange={(checked) => {
                  setStreamReplies(checked);
                  setResponseStreamingPreference(checked ? "on" : "off");
                }}
              />
            }
          />
          <SettingsRow
            label={
              <Label
                htmlFor={showToolActivityId}
                className="text-[14px] font-normal text-foreground"
              >
                <Trans>Show when a bot is working</Trans>
              </Label>
            }
            control={
              <Switch
                id={showToolActivityId}
                data-testid="tool-activity-toggle"
                checked={showToolActivity}
                onCheckedChange={(checked) => {
                  setShowToolActivity(checked);
                  setToolActivityPreference(checked ? "on" : "off");
                }}
              />
            }
          />
          <SettingsRow
            label={
              <Label htmlFor={noticeSoundId} className="text-[14px] font-normal text-foreground">
                <Trans>Notification sound</Trans>
              </Label>
            }
            control={
              <Switch
                id={noticeSoundId}
                data-testid="notice-sound-toggle"
                checked={noticeSound}
                onCheckedChange={(checked) => {
                  setNoticeSound(checked);
                  setNoticeSoundEnabled(checked);
                }}
              />
            }
          />
          <SettingsRow
            label={
              <Label
                htmlFor={loadRemoteImagesId}
                className="text-[14px] font-normal text-foreground"
              >
                <Trans>Load web images automatically</Trans>
              </Label>
            }
            control={
              <Switch
                id={loadRemoteImagesId}
                data-testid="remote-images-toggle"
                checked={loadRemoteImages}
                onCheckedChange={(checked) => {
                  setLoadRemoteImages(checked);
                  setRemoteImagesPreference(checked ? "on" : "off");
                }}
              />
            }
          />
        </div>
      </Disclosure>

      <TrustedLinkSitesSettings />
      <ComputerDeviceSettings />

      {showPassword || showSetPassword || passkeysSupported ? (
        <SettingsGroup title={<Trans>Security</Trans>}>
          {showPassword ? <ChangePasswordRow email={email} /> : null}
          {showSetPassword && email ? <SetPasswordRow email={email} /> : null}
          <PasskeySettings />
        </SettingsGroup>
      ) : null}

      <AccountDataSettings onImported={onAccountImported} onImportAgent={onImportAgent} />

      <AccountAccess onSecurity={setAccountSecurity} />
    </div>
  );
}

/** The share of the month's allowance left at which the bar warns that it is running out. */
const CREDITS_LOW_SHARE = 0.15;

/**
 * What is left of the platform credits: the total counting up, a bar for what is left of the month's allowance, where
 * the total comes from, and when the month's part comes back.
 */
function PlatformCreditsCard({ credits }: { credits: PlatformCreditsSummary }) {
  const { t, i18n } = useLingui();
  const count = new Intl.NumberFormat(i18n.locale);
  const counted = useCountUp(credits.total);
  const grown = useAfterFirstFrame();
  const date = new Intl.DateTimeFormat(i18n.locale, {
    day: "numeric",
    month: "short",
    timeZone: PLATFORM_CREDIT_TIME_ZONE,
  }).format(new Date(credits.resetsAt));
  if (credits.total <= 0) {
    return <p className="text-[14px] text-foreground">{t`No credits. Renews ${date}`}</p>;
  }
  const monthly = count.format(credits.monthlyRemaining);
  const topup = count.format(credits.topup);
  const low =
    credits.monthlyAllowance > 0 &&
    credits.monthlyRemaining / credits.monthlyAllowance <= CREDITS_LOW_SHARE;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[28px] leading-none font-medium tabular-nums text-foreground">
        <span className="sr-only">{count.format(credits.total)}</span>
        <span aria-hidden="true">{count.format(counted)}</span>
      </p>
      {credits.monthlyAllowance > 0 ? (
        <Meter
          aria-label={t`Credits`}
          value={Math.min(credits.monthlyRemaining, credits.monthlyAllowance)}
          min={0}
          max={credits.monthlyAllowance}
        >
          <MeterTrack>
            <MeterIndicator
              className={low ? "bg-warning" : undefined}
              style={grown ? undefined : { width: 0 }}
            />
          </MeterTrack>
        </Meter>
      ) : null}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[12.5px] text-muted-foreground">
        <span>{t`Monthly ${monthly} · Top-ups ${topup}`}</span>
        <span>{t`Renews ${date}`}</span>
      </div>
    </div>
  );
}

type UsageRow = NonNullable<UsageSummary["models"]>[number];

/** A figure is unknown when either part of it is, as in the totals above. */
const addFigure = (left: number | null, right: number | null) =>
  left === null || right === null ? null : left + right;

/** Models the product names alike are one line, with their calls, tokens and cost added up. */
function mergeAlike(rows: UsageRow[], keyOf: (row: UsageRow) => string): UsageRow[] {
  const merged = new Map<string, UsageRow>();
  for (const row of rows) {
    const key = keyOf(row);
    const seen = merged.get(key);
    merged.set(
      key,
      seen
        ? {
            ...seen,
            modelCalls: seen.modelCalls + row.modelCalls,
            inputTokens: addFigure(seen.inputTokens, row.inputTokens),
            outputTokens: addFigure(seen.outputTokens, row.outputTokens),
            totalTokens: addFigure(seen.totalTokens, row.totalTokens),
            costUsd: addFigure(seen.costUsd, row.costUsd),
          }
        : row,
    );
  }
  return [...merged.values()];
}

export function UsageSettingsPanel({
  usage,
  credits,
  creditsError = false,
  creditLedger,
  panelRef,
}: {
  usage?: UsageSummary | null;
  credits?: PlatformCreditsSummary | null;
  /** The credits could not be loaded, which is said instead of showing nothing. */
  creditsError?: boolean;
  creditLedger?: CreditLedgerView;
  panelRef?: RefObject<HTMLDivElement | null>;
}) {
  const { t, i18n } = useLingui();
  const count = new Intl.NumberFormat(i18n.locale);
  const usd = new Intl.NumberFormat(i18n.locale, { style: "currency", currency: "USD" });
  const number = (value: number | null | undefined) => (value == null ? "—" : count.format(value));
  const cost = (value: number | null | undefined) =>
    value == null ? "—" : value > 0 && value < 0.01 ? `<${usd.format(0.01)}` : usd.format(value);
  const usageModels = usage?.models ?? [];
  const hasTokens =
    usage?.totalTokens != null ||
    usageModels.some(
      (row) => row.totalTokens != null || row.inputTokens != null || row.outputTokens != null,
    );
  const hasCost = usage?.costUsd != null || usageModels.some((row) => row.costUsd != null);
  const models = mergeAlike(
    usageModels,
    (row) =>
      `${neutralProductLabel(row.model, "model")}|${neutralProductLabel(row.provider, "provider")}`,
  );
  const product = t`Orb`;
  const [breakdown, setBreakdown] = useState<"model" | "bot">("model");
  const bots = usage?.bots ?? [];
  const showBots = breakdown === "bot" && bots.length > 0;
  return (
    <div ref={panelRef} tabIndex={-1} data-testid="usage-settings" className="outline-none">
      {credits || creditsError ? (
        <section data-testid="platform-credits" className="mb-6">
          <div className="mb-3 flex items-center gap-2">
            <SettingsSectionHeading className="mb-0">
              <Trans>Credits</Trans>
            </SettingsSectionHeading>
            <InfoTooltip label={t`Credits`}>
              {t`Credits belong to the workspace. Private spaces spend from the same allowance.`}
            </InfoTooltip>
          </div>
          <div className="ui-card px-4 py-4">
            {credits ? (
              <PlatformCreditsCard credits={credits} />
            ) : (
              <p role="alert" className="text-[13px] text-destructive">
                <Trans>Could not load credits</Trans>
              </p>
            )}
          </div>
        </section>
      ) : null}
      {creditLedger ? (
        <CreditLedgerCard
          items={creditLedger.items}
          nextCursor={creditLedger.nextCursor}
          isLoading={creditLedger.isLoading}
          isError={creditLedger.isError}
          isFetchingNextPage={creditLedger.isFetchingNextPage}
          onLoadMore={creditLedger.loadMore}
        />
      ) : null}
      {usage ? (
        <dl className="grid grid-cols-3 gap-3">
          {[
            { label: t`Runs`, value: number(usage.runs) },
            ...(usage.totalTokens != null
              ? [{ label: t`Tokens`, value: number(usage.totalTokens) }]
              : []),
            ...(usage.costUsd != null ? [{ label: t`Cost`, value: cost(usage.costUsd) }] : []),
          ].map((stat) => (
            <div key={stat.label} className="ui-card px-4 py-3">
              <dt className="text-[12.5px] text-muted-foreground">{stat.label}</dt>
              <dd className="mt-1 text-[18px] font-medium tabular-nums text-foreground">
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {usage?.daily?.some((day) => day.totalTokens > 0) ? (
        <UsageTrend days={usage.daily} format={number} />
      ) : null}
      {bots.length > 1 && models.length > 0 ? (
        <ToggleGroup
          aria-label={t`Usage by`}
          data-testid="usage-breakdown"
          value={[breakdown]}
          onValueChange={([next]) => {
            if (next === "model" || next === "bot") setBreakdown(next);
          }}
          spacing={1}
          className="mt-4 grid w-fit grid-cols-2 rounded-lg bg-muted p-1"
        >
          <ToggleGroupItem
            value="model"
            className="text-[13px] aria-pressed:bg-background aria-pressed:shadow-sm"
          >
            <Trans>Model</Trans>
          </ToggleGroupItem>
          <ToggleGroupItem
            value="bot"
            className="text-[13px] aria-pressed:bg-background aria-pressed:shadow-sm"
          >
            <Trans>Bot</Trans>
          </ToggleGroupItem>
        </ToggleGroup>
      ) : null}
      {showBots ? (
        <div className="mt-4 ui-card px-2" data-testid="usage-by-bot">
          <Table className="text-[13.5px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="text-muted-foreground">
                  <Trans>Bot</Trans>
                </TableHead>
                <TableHead className="text-right text-muted-foreground">
                  <Trans>Calls</Trans>
                </TableHead>
                {hasTokens ? (
                  <TableHead className="text-right text-muted-foreground">
                    <Trans>Tokens</Trans>
                  </TableHead>
                ) : null}
                {hasCost ? (
                  <TableHead className="text-right text-muted-foreground">
                    <Trans>Cost</Trans>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {bots.map((row) => (
                <TableRow key={row.botId ?? "none"} className="hover:bg-transparent">
                  <TableCell>
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="size-2 shrink-0 rounded-full bg-muted-foreground"
                        style={row.botColor ? { backgroundColor: row.botColor } : undefined}
                      />
                      {row.botName ?? t`Other`}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {number(row.modelCalls)}
                  </TableCell>
                  {hasTokens ? (
                    <TableCell className="text-right tabular-nums">
                      {number(row.totalTokens)}
                    </TableCell>
                  ) : null}
                  {hasCost ? (
                    <TableCell className="text-right tabular-nums">{cost(row.costUsd)}</TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : models.length > 0 ? (
        <div className="mt-4 ui-card px-2">
          <Table className="text-[13.5px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="text-muted-foreground">
                  <Trans>Model</Trans>
                </TableHead>
                <TableHead className="text-right text-muted-foreground">
                  <Trans>Calls</Trans>
                </TableHead>
                {hasTokens ? (
                  <>
                    <TableHead className="text-right text-muted-foreground">
                      <Trans>Input</Trans>
                    </TableHead>
                    <TableHead className="text-right text-muted-foreground">
                      <Trans>Output</Trans>
                    </TableHead>
                  </>
                ) : null}
                {hasCost ? (
                  <TableHead className="text-right text-muted-foreground">
                    <Trans>Cost</Trans>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {models.map((row) => {
                const modelLabel = neutralProductLabel(row.model, "model");
                const providerLabel = neutralProductLabel(row.provider, "provider");
                const showProvider = providerLabel !== modelLabel && providerLabel !== product;
                return (
                  <TableRow key={`${row.provider}:${row.model}`} className="hover:bg-transparent">
                    <TableCell>
                      <div className="text-foreground">{modelLabel}</div>
                      {showProvider ? (
                        <div className="text-[12px] text-muted-foreground">{providerLabel}</div>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {number(row.modelCalls)}
                    </TableCell>
                    {hasTokens ? (
                      <>
                        <TableCell className="text-right tabular-nums">
                          {number(row.inputTokens)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {number(row.outputTokens)}
                        </TableCell>
                      </>
                    ) : null}
                    {hasCost ? (
                      <TableCell className="text-right tabular-nums">{cost(row.costUsd)}</TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Copiado do OpenBot: UsageChart (packages/ui/src/features/usage/UsageChart.tsx), as plain bars: tokens for each of
 * the last days, the tallest day full height.
 */
function UsageTrend({
  days,
  format,
}: {
  days: NonNullable<UsageSummary["daily"]>;
  format: (value: number) => string;
}) {
  const { t, i18n } = useLingui();
  const top = Math.max(1, ...days.map((day) => day.totalTokens));
  const label = (day: string) =>
    new Date(`${day}T12:00:00Z`).toLocaleDateString(i18n.locale, {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
  const first = days[0];
  const last = days.at(-1);
  return (
    <section className="mt-4 ui-card px-4 py-3" data-testid="usage-trend">
      <h3 className="mb-3 text-[12.5px] text-muted-foreground">
        <Trans>Tokens per day</Trans>
      </h3>
      <ol className="flex h-24 items-end gap-[3px]" aria-label={t`Tokens per day`}>
        {days.map((day) => (
          <li
            key={day.day}
            className="flex h-full min-w-0 flex-1 items-end"
            title={`${label(day.day)}: ${format(day.totalTokens)}`}
          >
            <span className="sr-only">{`${label(day.day)}: ${format(day.totalTokens)}`}</span>
            <span
              aria-hidden="true"
              className="w-full rounded-t-[3px] bg-primary/70"
              style={{
                height:
                  day.totalTokens > 0 ? `${Math.max(4, (day.totalTokens / top) * 100)}%` : "1px",
              }}
            />
          </li>
        ))}
      </ol>
      {first && last ? (
        <div
          className="mt-1.5 flex justify-between text-[11.5px] text-muted-foreground"
          aria-hidden="true"
        >
          <span>{label(first.day)}</span>
          <span>{label(last.day)}</span>
        </div>
      ) : null}
    </section>
  );
}

export function ComputerSettingsPanel({
  sandboxProvider,
  computerIdleMinutes,
  activeBotId,
  onSandboxProviderChange,
  onRecoveryDismissed,
}: {
  sandboxProvider?: string | null;
  computerIdleMinutes?: number | null;
  activeBotId?: string;
  onSandboxProviderChange?: (sandboxProvider: string) => void;
  onRecoveryDismissed?: () => void;
}) {
  const isCloud = computerModeFor(sandboxProvider) === "cloud";
  const [computerStatus, setComputerStatus] = useState<ComputerStatus | null>(null);

  const refreshComputerStatus = useCallback(async () => {
    if (!isCloud || !activeBotId) {
      setComputerStatus(null);
      return;
    }
    try {
      const status = await rpc.computer.status({ botId: activeBotId });
      setComputerStatus(status);
    } catch {
      // Keep the mode card rendered even when live status is unavailable.
    }
  }, [activeBotId, isCloud]);

  useEffect(() => {
    void refreshComputerStatus();
  }, [refreshComputerStatus]);

  return (
    <div className="space-y-4">
      <ComputerModeCard
        sandboxProvider={sandboxProvider}
        idleMinutes={computerIdleMinutes}
        computerState={computerStatus?.state ?? null}
        actions={
          isCloud && activeBotId && computerStatus ? (
            <ComputerMaintenanceActions
              botId={activeBotId}
              computer={computerStatus}
              onChanged={refreshComputerStatus}
            />
          ) : null
        }
      />
      {computersAreUnavailable(sandboxProvider) ? (
        <div data-testid="computers-setup-settings" className="ui-card px-4 py-4">
          <h3 className="text-heading3 font-medium text-foreground">
            <Trans>Turn computers on</Trans>
          </h3>
          <ComputersUnavailableHint
            className="mt-3 text-[13px] leading-relaxed text-muted-foreground"
            sandboxProvider={sandboxProvider}
            onRecovered={onSandboxProviderChange}
            onRecoveryDismissed={onRecoveryDismissed}
          />
        </div>
      ) : null}
    </div>
  );
}

export function UpdatesSettingsPanel() {
  return (
    <div className="space-y-5">
      <DesktopUpdateSection />
    </div>
  );
}

/** An account that signs in by e-mail code has no password yet; the link sent to its own address lets it choose one. */
function SetPasswordRow({ email }: { email: string }) {
  const { t } = useLingui();
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await authClient.requestPasswordReset({
        email,
        redirectTo: new URL("/reset-password", window.location.origin).href,
      });
      if (result.error) {
        setError(authErrorText(result.error, t`Could not send the email`));
        return;
      }
      setSent(true);
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsRow
      label={<Trans>Password</Trans>}
      control={
        sent ? (
          <span className="text-sm text-muted-foreground">
            <Trans>Check your email</Trans>
          </span>
        ) : (
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => void send()}>
            <Trans>Set password</Trans>
          </Button>
        )
      }
    >
      {error ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </SettingsRow>
  );
}

function ChangePasswordRow({ email }: { email?: string | null }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function changePassword() {
    if (pending) return;
    if (newPassword !== confirmation) {
      setError(t`Passwords do not match`);
      return;
    }
    setPending(true);
    setSaved(false);
    setError(null);
    try {
      const result = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (result.error) {
        setError(authErrorText(result.error, t`Could not change password`));
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmation("");
      setOpen(false);
      setSaved(true);
    } catch {
      setError(t`Could not reach the server`);
    } finally {
      setPending(false);
    }
  }

  function close() {
    setOpen(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmation("");
    setError(null);
  }

  return (
    <SettingsRow
      label={<Trans>Password</Trans>}
      control={
        open ? null : (
          <>
            {saved ? <SuccessPop label={t`Password updated`} /> : null}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSaved(false);
                setOpen(true);
              }}
            >
              <Trans>Change password</Trans>
            </Button>
          </>
        )
      }
    >
      {open ? (
        <form
          className="mt-3"
          onSubmit={(event) => {
            event.preventDefault();
            void changePassword();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !pending) {
              event.stopPropagation();
              close();
            }
          }}
        >
          <div className="grid gap-3">
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={email ?? ""}
              readOnly
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
            />
            <SettingsPasswordInput
              label={t`Current password`}
              autoComplete="current-password"
              autoFocus
              value={currentPassword}
              onChange={setCurrentPassword}
            />
            <SettingsPasswordInput
              label={t`New password`}
              autoComplete="new-password"
              value={newPassword}
              onChange={setNewPassword}
            />
            <SettingsPasswordInput
              label={t`Confirm password`}
              autoComplete="new-password"
              value={confirmation}
              onChange={setConfirmation}
            />
          </div>
          {error ? (
            <p role="alert" className="mt-3 text-[12.5px] text-destructive">
              {error}
            </p>
          ) : null}
          <div className="mt-4 flex items-center gap-3">
            <Button type="submit" disabled={pending || !currentPassword || !newPassword}>
              {pending ? <Trans>Changing…</Trans> : <Trans>Save</Trans>}
            </Button>
            <Button type="button" variant="ghost" disabled={pending} onClick={close}>
              <Trans>Cancel</Trans>
            </Button>
          </div>
        </form>
      ) : null}
    </SettingsRow>
  );
}

function SettingsPasswordInput({
  label,
  autoComplete,
  autoFocus,
  value,
  onChange,
}: {
  label: string;
  autoComplete: "current-password" | "new-password";
  autoFocus?: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="password"
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        minLength={autoComplete === "new-password" ? MIN_PASSWORD_LENGTH : undefined}
        maxLength={MAX_PASSWORD_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

function UiLocalePicker({
  value,
  onChange,
}: {
  value: UiLocale;
  onChange: (locale: UiLocale) => void;
}) {
  const { t } = useLingui();
  return (
    <OptionSelect
      className="w-56 max-w-full"
      data-testid="ui-locale-select"
      aria-label={t`Language`}
      options={UI_LOCALES.map((code) => ({ value: code, label: UI_LOCALE_LABELS[code] }))}
      value={value}
      onValueChange={onChange}
    />
  );
}
