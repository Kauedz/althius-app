import type {
  Account,
  BookingCalendar,
  BookingStatus,
  ConnectedCalendarSummary,
  Contact,
  ExternalCalendarEvent,
  ExternalCalendarProvider,
  MeetingBooking,
  SpaceMemberSummary,
} from "@althius/contracts";
import { isValidMeetingUrl } from "@althius/contracts";
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  NativeSelect,
  NativeSelectOption,
  Spinner,
  Switch,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
  toast,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  UserX,
  Video,
  X,
} from "lucide-react";
import type { FormEvent } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { EmptyState } from "../../components/list-toolbar";
import { useWorkspaceOwnership } from "../../lib/accounts/use-ownership";
import { useCopyText } from "../../lib/copy-text";
import { AGENDA_ENABLED } from "../../lib/features";
import { rpc } from "../../lib/rpc";
import { errorText } from "../../lib/user-error";
import { withShellOverlay } from "../shell-overlay";

const TIMEZONE_OPTIONS = [
  "America/Sao_Paulo",
  "America/Manaus",
  "America/Recife",
  "America/Belem",
  "America/Fortaleza",
  "America/Cuiaba",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Europe/Lisbon",
  "Europe/London",
  "UTC",
] as const;

const DURATION_OPTIONS = [15, 30, 45, 60, 90] as const;
const BUFFER_OPTIONS = [0, 5, 10, 15, 30] as const;
const MIN_NOTICE_OPTIONS = [0, 30, 60, 120, 240, 1440] as const;
const ADVANCE_DAYS_OPTIONS = [7, 14, 30, 60, 90] as const;
const AUTO_REFRESH_MS = 5 * 60 * 1000;

type ScheduleView = "week" | "day";
type MeetingLinkMode = "generate" | "manual";

interface CalendarFormState {
  id: string | null;
  name: string;
  description: string;
  slug: string;
  active: boolean;
  durationMinutes: number;
  bufferMinutes: number;
  timezone: string;
  minNoticeMinutes: number;
  maxAdvanceDays: number;
  availableDays: number[];
  windowStart: string;
  windowEnd: string;
  skipBrazilHolidays: boolean;
  meetingUrl: string;
  hostUserIds: string[];
  sendEmailReminders: boolean;
  sendWhatsappReminders: boolean;
}

interface MeetingFormState {
  title: string;
  accountId: string;
  contactId: string;
  guestName: string;
  guestEmail: string;
  guestCompany: string;
  guestPhone: string;
  date: string;
  time: string;
  durationMinutes: number;
  timezone: string;
  notes: string;
  linkMode: MeetingLinkMode;
  meetingUrl: string;
  calendarProvider: ExternalCalendarProvider | "";
}

type MergedAgendaItem =
  | { kind: "booking"; sortKey: string; allDay: false; booking: MeetingBooking }
  | { kind: "external"; sortKey: string; allDay: boolean; event: ExternalCalendarEvent };

function emptyCalendarForm(defaultHostId?: string): CalendarFormState {
  return {
    id: null,
    name: "",
    description: "",
    slug: "",
    active: true,
    durationMinutes: 30,
    bufferMinutes: 10,
    timezone: "America/Sao_Paulo",
    minNoticeMinutes: 120,
    maxAdvanceDays: 30,
    availableDays: [1, 2, 3, 4, 5],
    windowStart: "09:00",
    windowEnd: "18:00",
    skipBrazilHolidays: true,
    meetingUrl: "",
    hostUserIds: defaultHostId ? [defaultHostId] : [],
    sendEmailReminders: true,
    sendWhatsappReminders: false,
  };
}

function calendarToForm(cal: BookingCalendar): CalendarFormState {
  return {
    id: cal.id,
    name: cal.name,
    description: cal.description ?? "",
    slug: cal.slug,
    active: cal.active,
    durationMinutes: cal.durationMinutes,
    bufferMinutes: cal.bufferMinutes,
    timezone: cal.timezone,
    minNoticeMinutes: cal.minNoticeMinutes,
    maxAdvanceDays: cal.maxAdvanceDays,
    availableDays: [...cal.availableDays],
    windowStart: cal.windowStart,
    windowEnd: cal.windowEnd,
    skipBrazilHolidays: cal.skipBrazilHolidays,
    meetingUrl: cal.meetingUrl ?? "",
    hostUserIds: [...cal.hostUserIds],
    sendEmailReminders: cal.sendEmailReminders,
    sendWhatsappReminders: cal.sendWhatsappReminders,
  };
}

function defaultDisplayTimezone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (resolved) return resolved;
  } catch {
    // Fallback below
  }
  return "America/Sao_Paulo";
}

function dateKeyInTimezone(date: Date, timezone: string): string {
  if (!Number.isFinite(date.getTime())) return "1970-01-01";
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }
}

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1, 12, 0, 0));
}

function formatUtcDateKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function addDaysToKey(key: string, delta: number): string {
  const d = parseDateKey(key);
  d.setUTCDate(d.getUTCDate() + delta);
  return formatUtcDateKey(d);
}

function startOfWeekMondayKey(key: string): string {
  const d = parseDateKey(key);
  const weekday = d.getUTCDay();
  const diff = weekday === 0 ? -6 : 1 - weekday;
  d.setUTCDate(d.getUTCDate() + diff);
  return formatUtcDateKey(d);
}

/** Converts a wall-clock YYYY-MM-DD + HH:mm in `timezone` into a UTC ISO string. */
export function localDateTimeToUtcIso(dateStr: string, timeStr: string, timezone: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  if (
    !y ||
    !m ||
    !d ||
    hh === undefined ||
    mm === undefined ||
    Number.isNaN(hh) ||
    Number.isNaN(mm)
  ) {
    return new Date().toISOString();
  }
  const guessMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(guessMs));
    const num = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const zonedAsUtc = Date.UTC(
      num("year"),
      num("month") - 1,
      num("day"),
      num("hour") % 24,
      num("minute"),
      num("second"),
    );
    const offsetMs = zonedAsUtc - guessMs;
    return new Date(guessMs - offsetMs).toISOString();
  } catch {
    return new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();
  }
}

function formatDayHeadingFromKey(key: string, locale?: string): string {
  const date = parseDateKey(key);
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    weekday: "long",
    day: "2-digit",
    month: "long",
  }).format(date);
}

function formatShortDateFromKey(key: string, locale?: string, withYear = false): string {
  const date = parseDateKey(key);
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  }).format(date);
}

function fullPublicUrl(publicPath: string): string {
  try {
    return new URL(publicPath, window.location.origin).href;
  } catch {
    return publicPath;
  }
}

function formatSlotTime(iso: string, timezone: string, locale?: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return iso.slice(11, 16);
  }
}

function formatFullDateTime(iso: string, timezone: string, locale?: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      weekday: "long",
      day: "2-digit",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return iso;
  }
}

function nextRoundedHour(timezone: string): string {
  const now = new Date(Date.now() + 60 * 60_000);
  try {
    const hourStr = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(now);
    const hour = Number(hourStr) % 24;
    return `${String(hour).padStart(2, "0")}:00`;
  } catch {
    return "10:00";
  }
}

function emptyMeetingForm(
  defaultDateKey: string,
  timezone: string,
  connectedCalendars: readonly ConnectedCalendarSummary[],
): MeetingFormState {
  const defaultProvider = connectedCalendars[0]?.provider ?? "";
  return {
    title: "",
    accountId: "",
    contactId: "",
    guestName: "",
    guestEmail: "",
    guestCompany: "",
    guestPhone: "",
    date: defaultDateKey,
    time: nextRoundedHour(timezone),
    durationMinutes: 30,
    timezone,
    notes: "",
    linkMode: defaultProvider ? "generate" : "manual",
    meetingUrl: "",
    calendarProvider: defaultProvider,
  };
}

function providerLabel(provider: ExternalCalendarProvider, t: ReturnType<typeof useLingui>["t"]) {
  return provider === "googlecalendar" ? t`Google Calendar` : t`Outlook`;
}

function providerVideoLabel(
  provider: ExternalCalendarProvider,
  t: ReturnType<typeof useLingui>["t"],
) {
  return provider === "googlecalendar"
    ? t`Google Meet (via Google Calendar)`
    : t`Microsoft Teams (via Outlook)`;
}

function CalendarEditorDialog({
  open,
  initial,
  members,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  initial: CalendarFormState;
  members: readonly SpaceMemberSummary[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = useLingui();
  const [form, setForm] = useState<CalendarFormState>(initial);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setForm(initial);
      setFormError(null);
    }
  }, [open, initial]);

  const weekdays = [
    { id: 1, label: t`Mon` },
    { id: 2, label: t`Tue` },
    { id: 3, label: t`Wed` },
    { id: 4, label: t`Thu` },
    { id: 5, label: t`Fri` },
    { id: 6, label: t`Sat` },
    { id: 7, label: t`Sun` },
  ];

  const meetingUrlInvalid =
    form.meetingUrl.trim().length > 0 && !isValidMeetingUrl(form.meetingUrl.trim());

  function toggleDay(dayId: number) {
    setForm((current) => {
      const has = current.availableDays.includes(dayId);
      const next = has
        ? current.availableDays.filter((d) => d !== dayId)
        : [...current.availableDays, dayId].sort((a, b) => a - b);
      return next.length > 0 ? { ...current, availableDays: next } : current;
    });
  }

  function toggleHost(userId: string) {
    setForm((current) => {
      const has = current.hostUserIds.includes(userId);
      const next = has
        ? current.hostUserIds.filter((id) => id !== userId)
        : [...current.hostUserIds, userId];
      return next.length > 0 ? { ...current, hostUserIds: next } : current;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || meetingUrlInvalid) return;
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim() ? form.description.trim() : null,
        ...(form.slug.trim() ? { slug: form.slug.trim() } : {}),
        active: form.active,
        durationMinutes: form.durationMinutes,
        bufferMinutes: form.bufferMinutes,
        timezone: form.timezone,
        minNoticeMinutes: form.minNoticeMinutes,
        maxAdvanceDays: form.maxAdvanceDays,
        availableDays: form.availableDays,
        windowStart: form.windowStart,
        windowEnd: form.windowEnd,
        skipBrazilHolidays: form.skipBrazilHolidays,
        meetingUrl: form.meetingUrl.trim() ? form.meetingUrl.trim() : null,
        ...(form.hostUserIds.length > 0 ? { hostUserIds: form.hostUserIds } : {}),
        sendEmailReminders: form.sendEmailReminders,
        sendWhatsappReminders: form.sendWhatsappReminders,
      };
      if (form.id) {
        await rpc.bookings.calendars.update({ id: form.id, ...payload });
        toast.success(t`Calendar updated`);
      } else {
        await rpc.bookings.calendars.create(payload);
        toast.success(t`Calendar created`);
      }
      await onSaved();
      onOpenChange(false);
    } catch (error) {
      setFormError(errorText(error, t`Could not save calendar`));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>
              {form.id ? <Trans>Edit booking calendar</Trans> : <Trans>New booking calendar</Trans>}
            </DialogTitle>
          </DialogHeader>

          <Field>
            <FieldLabel htmlFor="cal-name">
              <Trans>Name</Trans>
            </FieldLabel>
            <Input
              id="cal-name"
              required
              maxLength={120}
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              placeholder={t`Demo 30 min`}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="cal-desc">
              <Trans>Short description (optional)</Trans>
            </FieldLabel>
            <Textarea
              id="cal-desc"
              rows={2}
              maxLength={500}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              placeholder={t`Quick conversation to align next steps`}
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor="cal-duration">
                <Trans>Duration</Trans>
              </FieldLabel>
              <NativeSelect
                id="cal-duration"
                value={String(form.durationMinutes)}
                onChange={(event) =>
                  setForm({ ...form, durationMinutes: Number(event.target.value) })
                }
              >
                {DURATION_OPTIONS.map((m) => (
                  <NativeSelectOption key={m} value={String(m)}>
                    {t`${m} min`}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="cal-buffer">
                <Trans>Buffer between meetings</Trans>
              </FieldLabel>
              <NativeSelect
                id="cal-buffer"
                value={String(form.bufferMinutes)}
                onChange={(event) =>
                  setForm({ ...form, bufferMinutes: Number(event.target.value) })
                }
              >
                {BUFFER_OPTIONS.map((m) => (
                  <NativeSelectOption key={m} value={String(m)}>
                    {m === 0 ? t`No buffer` : t`${m} min`}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor="cal-tz">
                <Trans>Time zone</Trans>
              </FieldLabel>
              <NativeSelect
                id="cal-tz"
                value={form.timezone}
                onChange={(event) => setForm({ ...form, timezone: event.target.value })}
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <NativeSelectOption key={tz} value={tz}>
                    {tz}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="cal-slug">
                <Trans>Link slug (optional)</Trans>
              </FieldLabel>
              <Input
                id="cal-slug"
                maxLength={64}
                value={form.slug}
                onChange={(event) => setForm({ ...form, slug: event.target.value })}
                placeholder={t`Generated automatically`}
              />
            </Field>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-foreground">
              <Trans>Available days</Trans>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {weekdays.map((day) => {
                const selected = form.availableDays.includes(day.id);
                return (
                  <button
                    key={day.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleDay(day.id)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor="cal-start">
                <Trans>Start time</Trans>
              </FieldLabel>
              <Input
                id="cal-start"
                type="time"
                value={form.windowStart}
                onChange={(event) => setForm({ ...form, windowStart: event.target.value })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="cal-end">
                <Trans>End time</Trans>
              </FieldLabel>
              <Input
                id="cal-end"
                type="time"
                value={form.windowEnd}
                onChange={(event) => setForm({ ...form, windowEnd: event.target.value })}
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor="cal-notice">
                <Trans>Minimum notice</Trans>
              </FieldLabel>
              <NativeSelect
                id="cal-notice"
                value={String(form.minNoticeMinutes)}
                onChange={(event) =>
                  setForm({ ...form, minNoticeMinutes: Number(event.target.value) })
                }
              >
                {MIN_NOTICE_OPTIONS.map((m) => (
                  <NativeSelectOption key={m} value={String(m)}>
                    {m === 0 ? t`Immediate` : m >= 60 ? t`${m / 60} h` : t`${m} min`}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="cal-advance">
                <Trans>Booking window</Trans>
              </FieldLabel>
              <NativeSelect
                id="cal-advance"
                value={String(form.maxAdvanceDays)}
                onChange={(event) =>
                  setForm({ ...form, maxAdvanceDays: Number(event.target.value) })
                }
              >
                {ADVANCE_DAYS_OPTIONS.map((d) => (
                  <NativeSelectOption key={d} value={String(d)}>
                    {t`${d} days ahead`}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="cal-meeting-url">
              <Trans>Meeting link (optional — Google Meet, Zoom…)</Trans>
            </FieldLabel>
            <Input
              id="cal-meeting-url"
              type="url"
              maxLength={500}
              aria-invalid={meetingUrlInvalid || undefined}
              value={form.meetingUrl}
              onChange={(event) => setForm({ ...form, meetingUrl: event.target.value })}
              placeholder="https://meet.google.com/..."
            />
            {meetingUrlInvalid ? (
              <p className="text-xs text-destructive">
                <Trans>Enter a valid https:// meeting link.</Trans>
              </p>
            ) : null}
          </Field>

          {members.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">
                <Trans>Hosts</Trans>{" "}
                {form.hostUserIds.length > 1 ? (
                  <span className="font-normal text-muted-foreground">
                    · <Trans>Round-robin active</Trans>
                  </span>
                ) : null}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {members.map((member) => {
                  const picked = form.hostUserIds.includes(member.userId);
                  return (
                    <button
                      key={member.userId}
                      type="button"
                      aria-pressed={picked}
                      onClick={() => toggleHost(member.userId)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs transition-colors",
                        picked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {member.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/20 p-3">
            <div className="flex items-center justify-between gap-3 text-sm">
              <label htmlFor="booking-cal-holidays" className="cursor-pointer">
                <Trans>Skip Brazilian national holidays</Trans>
              </label>
              <Switch
                id="booking-cal-holidays"
                checked={form.skipBrazilHolidays}
                onCheckedChange={(checked) => setForm({ ...form, skipBrazilHolidays: checked })}
              />
            </div>
            <div className="flex items-center justify-between gap-3 text-sm">
              <label htmlFor="booking-cal-email-reminders" className="cursor-pointer">
                <Trans>Send e-mail confirmation and reminders (24h and 1h)</Trans>
              </label>
              <Switch
                id="booking-cal-email-reminders"
                checked={form.sendEmailReminders}
                onCheckedChange={(checked) => setForm({ ...form, sendEmailReminders: checked })}
              />
            </div>
            <div className="flex items-center justify-between gap-3 text-sm">
              <label htmlFor="booking-cal-whatsapp-reminders" className="cursor-pointer">
                <Trans>Send WhatsApp reminder when connected and number given</Trans>
              </label>
              <Switch
                id="booking-cal-whatsapp-reminders"
                checked={form.sendWhatsappReminders}
                onCheckedChange={(checked) => setForm({ ...form, sendWhatsappReminders: checked })}
              />
            </div>
            <div className="flex items-center justify-between gap-3 text-sm">
              <label htmlFor="booking-cal-active" className="cursor-pointer">
                <Trans>Calendar active</Trans>
              </label>
              <Switch
                id="booking-cal-active"
                checked={form.active}
                onCheckedChange={(checked) => setForm({ ...form, active: checked })}
              />
            </div>
          </div>

          {formError ? (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={saving || !form.name.trim() || meetingUrlInvalid}>
              {saving ? <Trans>Saving…</Trans> : <Trans>Save</Trans>}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreateMeetingDialog({
  open,
  defaultDateKey,
  defaultTimezone,
  connectedCalendars,
  onOpenChange,
  onConnectCalendar,
  onCreated,
}: {
  open: boolean;
  defaultDateKey: string;
  defaultTimezone: string;
  connectedCalendars: readonly ConnectedCalendarSummary[];
  onOpenChange: (open: boolean) => void;
  onConnectCalendar: () => void;
  onCreated: (booking: MeetingBooking) => Promise<void>;
}) {
  const { t } = useLingui();
  const [form, setForm] = useState<MeetingFormState>(() =>
    emptyMeetingForm(defaultDateKey, defaultTimezone, connectedCalendars),
  );
  const [accounts, setAccounts] = useState<Pick<Account, "id" | "name">[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setForm(emptyMeetingForm(defaultDateKey, defaultTimezone, connectedCalendars));
    setFormError(null);
    let active = true;
    const loadAccounts =
      typeof rpc.accounts?.list === "function"
        ? rpc.accounts.list({}).catch(() => [])
        : Promise.resolve([]);
    const loadContacts =
      typeof rpc.contacts?.list === "function"
        ? rpc.contacts.list({}).catch(() => [])
        : Promise.resolve([]);
    void Promise.all([loadAccounts, loadContacts]).then(([accList, contactList]) => {
      if (!active) return;
      setAccounts(accList);
      setContacts(contactList);
    });
    return () => {
      active = false;
    };
  }, [open, defaultDateKey, defaultTimezone, connectedCalendars]);

  const accountContacts = useMemo(
    () => (form.accountId ? contacts.filter((c) => c.accountId === form.accountId) : contacts),
    [contacts, form.accountId],
  );

  const hasConnectedCalendar = connectedCalendars.length > 0;
  const activeProvider = (form.calendarProvider || connectedCalendars[0]?.provider) as
    | ExternalCalendarProvider
    | undefined;
  const activeVideoLabel = activeProvider ? providerVideoLabel(activeProvider, t) : "";
  const manualUrlTrimmed = form.meetingUrl.trim();
  const manualUrlInvalid =
    form.linkMode === "manual" &&
    manualUrlTrimmed.length > 0 &&
    !isValidMeetingUrl(manualUrlTrimmed);

  function handleAccountChange(nextAccountId: string) {
    const picked = accounts.find((a) => a.id === nextAccountId);
    setForm((current) => ({
      ...current,
      accountId: nextAccountId,
      contactId: "",
      ...(picked ? { guestCompany: picked.name } : {}),
    }));
  }

  function handleContactChange(nextContactId: string) {
    const picked = contacts.find((c) => c.id === nextContactId);
    setForm((current) => ({
      ...current,
      contactId: nextContactId,
      ...(picked
        ? {
            accountId: current.accountId || picked.accountId,
            guestName: picked.name,
            guestEmail: picked.email ?? current.guestEmail,
            guestCompany: picked.accountName || current.guestCompany,
            guestPhone: picked.phone ?? current.guestPhone,
          }
        : {}),
    }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || manualUrlInvalid) return;
    setSaving(true);
    setFormError(null);
    try {
      const startsAt = localDateTimeToUtcIso(form.date, form.time, form.timezone);
      const generateLink = hasConnectedCalendar && form.linkMode === "generate";
      const created = await rpc.bookings.create({
        title: form.title.trim(),
        startsAt,
        durationMinutes: form.durationMinutes,
        timezone: form.timezone,
        guestName: form.guestName.trim(),
        guestEmail: form.guestEmail.trim(),
        guestCompany: form.guestCompany.trim(),
        ...(form.guestPhone.trim() ? { guestPhone: form.guestPhone.trim() } : {}),
        ...(form.accountId ? { accountId: form.accountId } : {}),
        ...(form.contactId ? { contactId: form.contactId } : {}),
        ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
        ...(generateLink
          ? {
              generateMeetingLink: true,
              ...(form.calendarProvider ? { calendarProvider: form.calendarProvider } : {}),
            }
          : manualUrlTrimmed
            ? { meetingUrl: manualUrlTrimmed }
            : {}),
      });
      toast.success(
        created.meetingUrl ? t`Meeting scheduled with video link` : t`Meeting scheduled`,
      );
      await onCreated(created);
      onOpenChange(false);
    } catch (error) {
      setFormError(errorText(error, t`Could not schedule meeting`));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} data-testid="create-meeting-form" className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>
              <Trans>New meeting</Trans>
            </DialogTitle>
            <DialogDescription>
              <Trans>
                Schedule a meeting on your Agenda with a pasted or automatically generated link.
              </Trans>
            </DialogDescription>
          </DialogHeader>

          <Field>
            <FieldLabel htmlFor="meeting-title">
              <Trans>Title</Trans>
            </FieldLabel>
            <Input
              id="meeting-title"
              required
              maxLength={140}
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
              placeholder={t`Discovery call`}
            />
          </Field>

          {accounts.length > 0 || contacts.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {accounts.length > 0 ? (
                <Field>
                  <FieldLabel htmlFor="meeting-account">
                    <Trans>Account (optional)</Trans>
                  </FieldLabel>
                  <NativeSelect
                    id="meeting-account"
                    value={form.accountId}
                    onChange={(event) => handleAccountChange(event.target.value)}
                  >
                    <NativeSelectOption value="">{t`Select an account`}</NativeSelectOption>
                    {accounts.map((acc) => (
                      <NativeSelectOption key={acc.id} value={acc.id}>
                        {acc.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
              ) : null}
              {accountContacts.length > 0 ? (
                <Field>
                  <FieldLabel htmlFor="meeting-contact">
                    <Trans>Contact (optional)</Trans>
                  </FieldLabel>
                  <NativeSelect
                    id="meeting-contact"
                    value={form.contactId}
                    onChange={(event) => handleContactChange(event.target.value)}
                  >
                    <NativeSelectOption value="">{t`Select a contact`}</NativeSelectOption>
                    {accountContacts.map((c) => (
                      <NativeSelectOption key={c.id} value={c.id}>
                        {c.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="meeting-guest-name">
                <Trans>Guest name</Trans>
              </FieldLabel>
              <Input
                id="meeting-guest-name"
                required
                minLength={2}
                maxLength={120}
                value={form.guestName}
                onChange={(event) => setForm({ ...form, guestName: event.target.value })}
                placeholder={t`Full name`}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="meeting-guest-email">
                <Trans>Guest e-mail</Trans>
              </FieldLabel>
              <Input
                id="meeting-guest-email"
                type="email"
                required
                maxLength={254}
                value={form.guestEmail}
                onChange={(event) => setForm({ ...form, guestEmail: event.target.value })}
                placeholder="nome@empresa.com.br"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="meeting-guest-company">
                <Trans>Company</Trans>
              </FieldLabel>
              <Input
                id="meeting-guest-company"
                required
                minLength={2}
                maxLength={200}
                value={form.guestCompany}
                onChange={(event) => setForm({ ...form, guestCompany: event.target.value })}
                placeholder={t`Company name`}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="meeting-guest-phone">
                <Trans>Phone / WhatsApp (optional)</Trans>
              </FieldLabel>
              <Input
                id="meeting-guest-phone"
                type="tel"
                maxLength={40}
                value={form.guestPhone}
                onChange={(event) => setForm({ ...form, guestPhone: event.target.value })}
                placeholder="(11) 99999-9999"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="meeting-date">
                <Trans>Date</Trans>
              </FieldLabel>
              <Input
                id="meeting-date"
                type="date"
                required
                value={form.date}
                onChange={(event) => setForm({ ...form, date: event.target.value })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="meeting-time">
                <Trans>Time</Trans>
              </FieldLabel>
              <Input
                id="meeting-time"
                type="time"
                required
                value={form.time}
                onChange={(event) => setForm({ ...form, time: event.target.value })}
              />
            </Field>
            <Field className="col-span-2 sm:col-span-1">
              <FieldLabel htmlFor="meeting-duration">
                <Trans>Duration</Trans>
              </FieldLabel>
              <NativeSelect
                id="meeting-duration"
                value={String(form.durationMinutes)}
                onChange={(event) =>
                  setForm({ ...form, durationMinutes: Number(event.target.value) })
                }
              >
                {DURATION_OPTIONS.map((m) => (
                  <NativeSelectOption key={m} value={String(m)}>
                    {t`${m} min`}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="meeting-timezone">
              <Trans>Time zone</Trans>
            </FieldLabel>
            <NativeSelect
              id="meeting-timezone"
              value={form.timezone}
              onChange={(event) => setForm({ ...form, timezone: event.target.value })}
            >
              {TIMEZONE_OPTIONS.map((tz) => (
                <NativeSelectOption key={tz} value={tz}>
                  {tz}
                </NativeSelectOption>
              ))}
              {!(TIMEZONE_OPTIONS as readonly string[]).includes(form.timezone) ? (
                <NativeSelectOption value={form.timezone}>{form.timezone}</NativeSelectOption>
              ) : null}
            </NativeSelect>
          </Field>

          {/* Meeting link section: generate via connected calendar or paste manually */}
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/20 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Video size={14} aria-hidden="true" />
                <Trans>Meeting link</Trans>
              </span>
              {hasConnectedCalendar ? (
                <ToggleGroup
                  aria-label={t`Meeting link mode`}
                  value={[form.linkMode]}
                  onValueChange={([next]) => {
                    if (next === "generate" || next === "manual") {
                      setForm({ ...form, linkMode: next });
                    }
                  }}
                  className="rounded-full border border-border/60 bg-background p-0.5"
                >
                  <ToggleGroupItem
                    value="generate"
                    data-testid="meeting-link-mode-generate"
                    className="h-7 rounded-full px-2.5 text-xs aria-pressed:bg-foreground aria-pressed:text-background"
                  >
                    <Trans>Generate link</Trans>
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="manual"
                    data-testid="meeting-link-mode-manual"
                    className="h-7 rounded-full px-2.5 text-xs aria-pressed:bg-foreground aria-pressed:text-background"
                  >
                    <Trans>Paste link</Trans>
                  </ToggleGroupItem>
                </ToggleGroup>
              ) : null}
            </div>

            {hasConnectedCalendar && form.linkMode === "generate" ? (
              <div className="flex flex-col gap-2">
                {connectedCalendars.length > 1 ? (
                  <Field>
                    <FieldLabel htmlFor="meeting-provider">
                      <Trans>Calendar provider</Trans>
                    </FieldLabel>
                    <NativeSelect
                      id="meeting-provider"
                      data-testid="meeting-provider-select"
                      value={form.calendarProvider}
                      onChange={(event) =>
                        setForm({
                          ...form,
                          calendarProvider: event.target.value as ExternalCalendarProvider,
                        })
                      }
                    >
                      {connectedCalendars.map((c) => (
                        <NativeSelectOption key={c.provider} value={c.provider}>
                          {providerVideoLabel(c.provider, t)}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    <Trans>Creates the event and generates a link via {activeVideoLabel}.</Trans>
                  </p>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Input
                  id="meeting-url"
                  data-testid="meeting-url-input"
                  type="url"
                  maxLength={500}
                  aria-label={t`Meeting link URL`}
                  aria-invalid={manualUrlInvalid || undefined}
                  value={form.meetingUrl}
                  onChange={(event) => setForm({ ...form, meetingUrl: event.target.value })}
                  placeholder="https://meet.google.com/..., https://zoom.us/..., https://teams.microsoft.com/..."
                />
                {manualUrlInvalid ? (
                  <p role="alert" className="text-xs text-destructive">
                    <Trans>Enter a valid https:// meeting link.</Trans>
                  </p>
                ) : !hasConnectedCalendar ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      <Trans>
                        Connect Google Calendar or Outlook to generate links automatically.
                      </Trans>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        onConnectCalendar();
                      }}
                      className="cursor-pointer font-medium text-foreground underline underline-offset-4"
                    >
                      <Trans>Connect</Trans>
                    </button>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <Field>
            <FieldLabel htmlFor="meeting-notes">
              <Trans>Notes (optional)</Trans>
            </FieldLabel>
            <Textarea
              id="meeting-notes"
              rows={2}
              maxLength={500}
              value={form.notes}
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
              placeholder={t`Agenda or talking points`}
            />
          </Field>

          {formError ? (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button
              type="submit"
              data-testid="create-meeting-submit"
              disabled={
                saving ||
                !form.title.trim() ||
                !form.guestName.trim() ||
                !form.guestEmail.trim() ||
                !form.guestCompany.trim() ||
                manualUrlInvalid
              }
            >
              {saving ? <Trans>Scheduling…</Trans> : <Trans>Schedule meeting</Trans>}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MeetingDetailDialog({
  booking,
  busy,
  onClose,
  onStatusChange,
}: {
  booking: MeetingBooking | null;
  busy: boolean;
  onClose: () => void;
  onStatusChange: (bookingId: string, status: "done" | "no_show" | "cancelled") => Promise<void>;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n?.locale;
  const [copied, copyText] = useCopyText();

  if (!booking) return null;

  const statusLabel =
    booking.status === "done"
      ? t`Completed`
      : booking.status === "no_show"
        ? t`No-show`
        : booking.status === "cancelled"
          ? t`Cancelled`
          : t`Scheduled`;

  return (
    <Dialog open={Boolean(booking)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="meeting-detail-dialog">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{booking.title ?? booking.calendarName}</DialogTitle>
            <Badge
              variant={
                booking.status === "done"
                  ? "secondary"
                  : booking.status === "no_show" || booking.status === "cancelled"
                    ? "destructive"
                    : "outline"
              }
            >
              {statusLabel}
            </Badge>
          </div>
          <DialogDescription>
            {formatFullDateTime(booking.startsAt, booking.timezone, locale)} ({booking.timezone})
          </DialogDescription>
        </DialogHeader>

        <dl className="grid gap-2.5 rounded-xl border border-border bg-muted/20 p-3.5 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">
              <Trans>Company</Trans>
            </dt>
            <dd className="font-medium">
              {booking.accountId ? (
                <Link
                  to={`/app/contas/${booking.accountId}?tab=activity`}
                  onClick={onClose}
                  className="text-foreground underline underline-offset-4"
                >
                  {booking.accountName ?? booking.guestCompany}
                </Link>
              ) : (
                booking.guestCompany
              )}
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">
              <Trans>Guest</Trans>
            </dt>
            <dd>
              {booking.guestName} · {booking.guestEmail}
            </dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">
              <Trans>Host</Trans>
            </dt>
            <dd>{booking.hostName}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">
              <Trans>Calendar</Trans>
            </dt>
            <dd className="flex items-center gap-1.5">
              <span>{booking.calendarName}</span>
              {booking.externalProvider ? (
                <Badge variant="outline" className="text-xs">
                  {providerLabel(booking.externalProvider, t)}
                </Badge>
              ) : null}
            </dd>
          </div>
          {booking.notes ? (
            <div className="flex flex-col gap-1 border-t border-border pt-2">
              <dt className="text-xs text-muted-foreground">
                <Trans>Notes</Trans>
              </dt>
              <dd className="text-xs whitespace-pre-wrap text-foreground/90">{booking.notes}</dd>
            </div>
          ) : null}
        </dl>

        {booking.meetingUrl ? (
          <div
            data-testid="meeting-detail-link-box"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
              <Link2 size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate text-foreground">{booking.meetingUrl}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  copyText(booking.meetingUrl as string);
                  toast.success(t`Meeting link copied`);
                }}
              >
                {copied ? (
                  <Check size={13} aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
                {copied ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
              </Button>
              <a
                href={booking.meetingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-primary px-2.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              >
                <ExternalLink size={13} aria-hidden="true" />
                <Trans>Join meeting</Trans>
              </a>
            </div>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            <Trans>No meeting link added.</Trans>
          </p>
        )}

        <DialogFooter>
          {booking.status === "scheduled" || booking.status === "no_show" ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={async () => {
                await onStatusChange(booking.id, "done");
                onClose();
              }}
            >
              <Check size={14} aria-hidden="true" />
              <Trans>Completed</Trans>
            </Button>
          ) : null}
          {booking.status === "scheduled" ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  await onStatusChange(booking.id, "no_show");
                  onClose();
                }}
              >
                <UserX size={14} aria-hidden="true" />
                <Trans>No-show</Trans>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  await onStatusChange(booking.id, "cancelled");
                  onClose();
                }}
              >
                <Trans>Cancel meeting</Trans>
              </Button>
            </>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Hub Agenda tab:
 * merges Althius meetings with connected Google Calendar / Outlook events in Week and Day views,
 * lets the team schedule meetings with pasted or auto-generated links, and manages booking links.
 */
export function AgendaTab(props: {
  /** Incremented by parent header button to open the new-calendar dialog. */
  createTrigger?: number;
  /** Incremented by parent header button to open the new-meeting dialog. */
  createMeetingTrigger?: number;
}) {
  if (!AGENDA_ENABLED) return null;
  return <AgendaTabContent {...props} />;
}

function AgendaTabContent({
  createTrigger = 0,
  createMeetingTrigger = 0,
}: {
  createTrigger?: number;
  createMeetingTrigger?: number;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n?.locale;
  const [, setSearchParams] = useSearchParams();
  const { me, members } = useWorkspaceOwnership();

  const [displayTimezone] = useState(() => defaultDisplayTimezone());
  const [viewMode, setViewMode] = useState<ScheduleView>("week");
  const [anchorDateKey, setAnchorDateKey] = useState(() =>
    dateKeyInTimezone(new Date(), defaultDisplayTimezone()),
  );

  const [calendars, setCalendars] = useState<BookingCalendar[]>([]);
  const [bookings, setBookings] = useState<MeetingBooking[]>([]);
  const [upcomingFallback, setUpcomingFallback] = useState<MeetingBooking | null>(null);
  const [connectedCalendars, setConnectedCalendars] = useState<ConnectedCalendarSummary[]>([]);
  const [externalEvents, setExternalEvents] = useState<ExternalCalendarEvent[]>([]);
  const [calendarFetchedAt, setCalendarFetchedAt] = useState<string | null>(null);
  const [calendarSyncError, setCalendarSyncError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshingExternal, setRefreshingExternal] = useState(false);

  const [calendarFilter, setCalendarFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingInitial, setEditingInitial] = useState<CalendarFormState>(() =>
    emptyCalendarForm(),
  );
  const [meetingDialogOpen, setMeetingDialogOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<MeetingBooking | null>(null);
  const [updatingBookingId, setUpdatingBookingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [, copyText] = useCopyText();

  const rangeStartKey = useMemo(
    () => (viewMode === "week" ? startOfWeekMondayKey(anchorDateKey) : anchorDateKey),
    [viewMode, anchorDateKey],
  );
  const spanDays = viewMode === "week" ? 7 : 1;
  const visibleDayKeys = useMemo(
    () => Array.from({ length: spanDays }, (_, i) => addDaysToKey(rangeStartKey, i)),
    [rangeStartKey, spanDays],
  );
  const rangeFromIso = useMemo(
    () => localDateTimeToUtcIso(rangeStartKey, "00:00", displayTimezone),
    [rangeStartKey, displayTimezone],
  );
  const rangeToIso = useMemo(
    () => localDateTimeToUtcIso(addDaysToKey(rangeStartKey, spanDays), "00:00", displayTimezone),
    [rangeStartKey, spanDays, displayTimezone],
  );

  const openConnectionsFlow = useCallback(() => {
    setSearchParams((prev) => withShellOverlay(prev, { kind: "integrations" }), { replace: false });
  }, [setSearchParams]);

  const reload = useCallback(
    async (opts?: { forceExternalRefresh?: boolean; silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      if (opts?.forceExternalRefresh) setRefreshingExternal(true);
      try {
        const calendarEventsLoader =
          typeof rpc.bookings?.calendarEvents === "function"
            ? rpc.bookings
                .calendarEvents({
                  from: rangeFromIso,
                  to: rangeToIso,
                  timezone: displayTimezone,
                  ...(opts?.forceExternalRefresh ? { forceRefresh: true } : {}),
                })
                .catch(() => null)
            : Promise.resolve(null);

        const [calList, bookingList, externalRes] = await Promise.all([
          rpc.bookings.calendars.list(),
          rpc.bookings.list({
            from: rangeFromIso,
            to: rangeToIso,
            ...(calendarFilter ? { calendarId: calendarFilter } : {}),
            ...(statusFilter !== "all" ? { status: statusFilter as BookingStatus } : {}),
          }),
          calendarEventsLoader,
        ]);

        setCalendars(calList);
        setBookings(bookingList);

        if (externalRes) {
          setConnectedCalendars(externalRes.connectedCalendars);
          setExternalEvents(externalRes.events);
          setCalendarFetchedAt(externalRes.syncedAt);
          setCalendarSyncError(externalRes.warning ?? null);
        }

        // If the visible window has no Althius meetings, check if there is an upcoming scheduled
        // meeting outside this range (e.g., booked Sunday for Monday next week) so the user never
        // sees an empty Agenda wondering where their meeting went.
        if (bookingList.length === 0 && statusFilter === "all" && !calendarFilter) {
          try {
            const upcoming = await rpc.bookings.list({
              from: new Date().toISOString(),
              status: "scheduled",
              limit: 1,
            });
            setUpcomingFallback(upcoming[0] ?? null);
          } catch {
            setUpcomingFallback(null);
          }
        } else {
          setUpcomingFallback(null);
        }
      } catch (error) {
        if (!opts?.silent) {
          toast.error(errorText(error, t`Could not load agenda`));
        }
      } finally {
        setLoading(false);
        setRefreshingExternal(false);
      }
    },
    [rangeFromIso, rangeToIso, displayTimezone, calendarFilter, statusFilter, t],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  // Periodic refresh every 5 minutes (aligned with server cache TTL) + live focus/visibility sync
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void reload({ silent: true });
      }
    }, AUTO_REFRESH_MS);

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void reload({ silent: true });
      }
    };
    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
    };
  }, [reload]);

  // Subscribe to workspace account events so public bookings in another tab appear automatically
  useEffect(() => {
    if (typeof rpc.accounts?.subscribe !== "function") return;
    let active = true;
    const controller = new AbortController();
    void (async () => {
      try {
        const stream = await rpc.accounts.subscribe(undefined, { signal: controller.signal });
        for await (const _ of stream) {
          if (!active) return;
          void reload({ silent: true });
        }
      } catch {
        // Ignore abort / transient stream disconnect in background listener
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [reload]);

  useEffect(() => {
    if (createTrigger > 0) {
      setEditingInitial(emptyCalendarForm(me?.userId));
      setEditorOpen(true);
    }
  }, [createTrigger, me?.userId]);

  useEffect(() => {
    if (createMeetingTrigger > 0) {
      setMeetingDialogOpen(true);
    }
  }, [createMeetingTrigger]);

  const statusLabel = (status: BookingStatus) => {
    if (status === "done") return t`Completed`;
    if (status === "no_show") return t`No-show`;
    if (status === "cancelled") return t`Cancelled`;
    return t`Scheduled`;
  };

  async function handleCopyLink(cal: BookingCalendar) {
    const url = fullPublicUrl(cal.publicPath);
    copyText(url);
    setCopiedId(cal.id);
    toast.success(t`Booking link copied`);
    window.setTimeout(() => setCopiedId((cur) => (cur === cal.id ? null : cur)), 2000);
  }

  async function handleDeleteCalendar(cal: BookingCalendar) {
    try {
      await rpc.bookings.calendars.delete({ id: cal.id });
      toast.success(t`Calendar deleted`);
      await reload();
    } catch (error) {
      toast.error(errorText(error, t`Could not delete calendar`));
    }
  }

  async function handleStatusChange(bookingId: string, status: "done" | "no_show" | "cancelled") {
    setUpdatingBookingId(bookingId);
    try {
      await rpc.bookings.updateStatus({ id: bookingId, status });
      if (status === "no_show") {
        toast.success(t`Marked as no-show — reschedule draft placed in Approvals`);
      } else if (status === "done") {
        toast.success(t`Meeting marked as completed`);
      } else {
        toast.success(t`Meeting cancelled`);
      }
      await reload({
        forceExternalRefresh: status === "cancelled" && connectedCalendars.length > 0,
      });
    } catch (error) {
      toast.error(errorText(error, t`Could not update meeting`));
    } finally {
      setUpdatingBookingId(null);
    }
  }

  async function handleMeetingCreated(created: MeetingBooking) {
    const meetingDateKey = dateKeyInTimezone(new Date(created.startsAt), displayTimezone);
    setCalendarFilter("");
    setStatusFilter("all");
    setBookings((prev) => [created, ...prev.filter((b) => b.id !== created.id)]);
    setUpcomingFallback(null);
    if (meetingDateKey !== anchorDateKey) {
      setAnchorDateKey(meetingDateKey);
    }
    await reload({
      forceExternalRefresh: Boolean(created.externalEventId),
      silent: true,
    });
  }

  const syncedExternalKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const item of bookings) {
      if (item.externalProvider && item.externalEventId) {
        keys.add(`${item.externalProvider}:${item.externalEventId}`);
      }
    }
    return keys;
  }, [bookings]);

  const itemsByDay = useMemo(() => {
    const map = new Map<string, MergedAgendaItem[]>();
    const push = (dayKey: string, entry: MergedAgendaItem) => {
      const list = map.get(dayKey) ?? [];
      list.push(entry);
      map.set(dayKey, list);
    };

    for (const item of bookings) {
      const key = dateKeyInTimezone(new Date(item.startsAt), displayTimezone);
      push(key, { kind: "booking", sortKey: item.startsAt, allDay: false, booking: item });
    }

    for (const ev of externalEvents) {
      if (syncedExternalKeys.has(`${ev.provider}:${ev.id}`)) continue;
      const key =
        ev.allDay && /^\d{4}-\d{2}-\d{2}/.test(ev.startsAt)
          ? ev.startsAt.slice(0, 10)
          : dateKeyInTimezone(new Date(ev.startsAt), displayTimezone);
      push(key, { kind: "external", sortKey: ev.startsAt, allDay: ev.allDay, event: ev });
    }

    for (const list of map.values()) {
      list.sort((a, b) => {
        if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
        return a.sortKey.localeCompare(b.sortKey);
      });
    }
    return map;
  }, [bookings, externalEvents, syncedExternalKeys, displayTimezone]);

  const totalVisibleItems = useMemo(
    () => visibleDayKeys.reduce((sum, key) => sum + (itemsByDay.get(key)?.length ?? 0), 0),
    [visibleDayKeys, itemsByDay],
  );

  const rangeHeading =
    viewMode === "day"
      ? formatDayHeadingFromKey(rangeStartKey, locale)
      : `${formatShortDateFromKey(rangeStartKey, locale)} – ${formatShortDateFromKey(addDaysToKey(rangeStartKey, 6), locale, true)}`;

  const todayKey = dateKeyInTimezone(new Date(), displayTimezone);
  const stepDays = viewMode === "week" ? 7 : 1;
  const calendarUpdatedTime = calendarFetchedAt
    ? formatSlotTime(calendarFetchedAt, displayTimezone, locale)
    : null;
  const upcomingTitle = upcomingFallback
    ? (upcomingFallback.title ?? upcomingFallback.calendarName)
    : "";
  const upcomingTime = upcomingFallback
    ? formatFullDateTime(upcomingFallback.startsAt, upcomingFallback.timezone, locale)
    : "";

  return (
    <div className="rk-scroll flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto pr-1">
      {/* External calendar connection / sync bar */}
      <section
        aria-label={t`Connected calendars`}
        data-testid="agenda-calendar-sync-bar"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-2.5 text-xs"
      >
        {connectedCalendars.length > 0 ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Calendar size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="font-medium text-foreground">
                <Trans>Synced calendars</Trans>
              </span>
              {connectedCalendars.map((c) => (
                <Badge key={c.provider} variant="secondary" className="text-xs">
                  {providerLabel(c.provider, t)}
                </Badge>
              ))}
              {calendarUpdatedTime ? (
                <span className="text-muted-foreground tabular-nums">
                  · {t`Updated ${calendarUpdatedTime}`}
                </span>
              ) : null}
              {calendarSyncError ? (
                <span className="text-destructive">· {calendarSyncError}</span>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="agenda-refresh-external"
                disabled={refreshingExternal}
                onClick={() => void reload({ forceExternalRefresh: true, silent: true })}
              >
                {refreshingExternal ? (
                  <Spinner className="size-3.5" aria-hidden="true" />
                ) : (
                  <RefreshCw size={13} aria-hidden="true" />
                )}
                <Trans>Refresh</Trans>
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
              <Calendar size={14} className="shrink-0" aria-hidden="true" />
              <span>
                <Trans>
                  Connect Google Calendar or Outlook to view your events here and generate meeting
                  links automatically.
                </Trans>
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="agenda-connect-calendar"
              onClick={openConnectionsFlow}
            >
              <Trans>Connect Google Calendar / Outlook</Trans>
            </Button>
          </>
        )}
      </section>

      {/* Merged schedule (Week / Day) */}
      <section aria-label={t`Schedule`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-medium text-foreground">
              {viewMode === "day" ? <Trans>Day schedule</Trans> : <Trans>Week schedule</Trans>}
            </h2>
            <span className="text-xs text-muted-foreground capitalize">{rangeHeading}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              aria-label={t`Schedule view`}
              value={[viewMode]}
              onValueChange={([next]) => {
                if (next === "week" || next === "day") setViewMode(next);
              }}
              className="rounded-full border border-border/60 bg-muted/60 p-0.5"
            >
              <ToggleGroupItem
                value="week"
                data-testid="agenda-view-week"
                className="h-7 rounded-full px-2.5 text-xs aria-pressed:bg-panel aria-pressed:shadow-sm"
              >
                <Trans>Week</Trans>
              </ToggleGroupItem>
              <ToggleGroupItem
                value="day"
                data-testid="agenda-view-day"
                className="h-7 rounded-full px-2.5 text-xs aria-pressed:bg-panel aria-pressed:shadow-sm"
              >
                <Trans>Day</Trans>
              </ToggleGroupItem>
            </ToggleGroup>

            {calendars.length > 1 ? (
              <NativeSelect
                size="sm"
                aria-label={t`Filter by calendar`}
                value={calendarFilter}
                onChange={(event) => setCalendarFilter(event.target.value)}
              >
                <NativeSelectOption value="">{t`All calendars`}</NativeSelectOption>
                {calendars.map((c) => (
                  <NativeSelectOption key={c.id} value={c.id}>
                    {c.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : null}

            <NativeSelect
              size="sm"
              aria-label={t`Filter by status`}
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <NativeSelectOption value="all">{t`All statuses`}</NativeSelectOption>
              <NativeSelectOption value="scheduled">{t`Scheduled`}</NativeSelectOption>
              <NativeSelectOption value="done">{t`Completed`}</NativeSelectOption>
              <NativeSelectOption value="no_show">{t`No-show`}</NativeSelectOption>
              <NativeSelectOption value="cancelled">{t`Cancelled`}</NativeSelectOption>
            </NativeSelect>

            <div className="flex items-center gap-1">
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={viewMode === "day" ? t`Previous day` : t`Previous week`}
                onClick={() => setAnchorDateKey((key) => addDaysToKey(key, -stepDays))}
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAnchorDateKey(dateKeyInTimezone(new Date(), displayTimezone))}
              >
                <Trans>Today</Trans>
              </Button>
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={viewMode === "day" ? t`Next day` : t`Next week`}
                onClick={() => setAnchorDateKey((key) => addDaysToKey(key, stepDays))}
              >
                <ChevronRight size={15} aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>

        {!loading && totalVisibleItems === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
            <p>
              {viewMode === "day" ? (
                <Trans>No meetings or events for this day.</Trans>
              ) : (
                <Trans>No meetings or events for this week.</Trans>
              )}
            </p>
            {upcomingFallback ? (
              <div
                data-testid="agenda-upcoming-jump"
                className="flex flex-wrap items-center justify-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
              >
                <span>
                  <Trans>
                    Next scheduled meeting: {upcomingTitle} ({upcomingTime})
                  </Trans>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setAnchorDateKey(
                      dateKeyInTimezone(new Date(upcomingFallback.startsAt), displayTimezone),
                    )
                  }
                >
                  <Trans>Go to date</Trans>
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setMeetingDialogOpen(true)}
              >
                <Plus size={14} aria-hidden="true" />
                <Trans>New meeting</Trans>
              </Button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {visibleDayKeys.map((key) => {
              const items = itemsByDay.get(key) ?? [];
              if (items.length === 0 && viewMode === "week") return null;
              return (
                <div
                  key={key}
                  data-testid={`agenda-day-${key}`}
                  className="rounded-xl border border-border bg-card"
                >
                  <h3 className="flex items-center justify-between gap-2 border-b border-border px-4 py-2 text-xs font-medium text-muted-foreground capitalize">
                    <span>{formatDayHeadingFromKey(key, locale)}</span>
                    {key === todayKey ? (
                      <Badge variant="secondary" className="text-xs normal-case">
                        <Trans>Today</Trans>
                      </Badge>
                    ) : null}
                  </h3>
                  {items.length === 0 ? (
                    <p className="px-4 py-5 text-center text-xs text-muted-foreground">
                      <Trans>No meetings or events for this day.</Trans>
                    </p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {items.map((entry) => {
                        if (entry.kind === "external") {
                          const ev = entry.event;
                          return (
                            <li
                              key={`${ev.provider}:${ev.id}`}
                              data-testid={`external-event-row-${ev.id}`}
                              data-source="external"
                              data-provider={ev.provider}
                              className="flex flex-wrap items-center justify-between gap-3 bg-muted/25 px-4 py-3 text-sm"
                            >
                              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground tabular-nums">
                                    <Clock size={13} aria-hidden="true" />
                                    {ev.allDay ? (
                                      <Trans>All day</Trans>
                                    ) : (
                                      `${formatSlotTime(ev.startsAt, displayTimezone, locale)} – ${formatSlotTime(ev.endsAt, displayTimezone, locale)}`
                                    )}
                                  </span>
                                  <span className="truncate font-medium text-foreground">
                                    {ev.title}
                                  </span>
                                  <Badge variant="outline" className="text-xs">
                                    {providerLabel(ev.provider, t)}
                                  </Badge>
                                </div>
                                {ev.location || ev.attendees.length > 0 ? (
                                  <p className="truncate text-xs text-muted-foreground">
                                    {[
                                      ev.location,
                                      ev.attendees.length > 0
                                        ? ev.attendees.slice(0, 3).join(", ")
                                        : null,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </p>
                                ) : null}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                {ev.meetingUrl ? (
                                  <a
                                    href={ev.meetingUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                                  >
                                    <ExternalLink size={13} aria-hidden="true" />
                                    <Trans>Join</Trans>
                                  </a>
                                ) : ev.htmlLink ? (
                                  <a
                                    href={ev.htmlLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                                  >
                                    <ExternalLink size={13} aria-hidden="true" />
                                    <Trans>Open</Trans>
                                  </a>
                                ) : null}
                              </div>
                            </li>
                          );
                        }

                        const item = entry.booking;
                        return (
                          <li
                            key={item.id}
                            data-testid={`booking-row-${item.id}`}
                            data-source="althius"
                            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                          >
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                                  <Clock
                                    size={13}
                                    className="text-muted-foreground"
                                    aria-hidden="true"
                                  />
                                  {formatSlotTime(item.startsAt, displayTimezone, locale)}
                                </span>
                                <button
                                  type="button"
                                  data-testid={`booking-detail-trigger-${item.id}`}
                                  onClick={() => setSelectedBooking(item)}
                                  className="cursor-pointer truncate text-left font-medium text-foreground hover:underline"
                                >
                                  {item.title ?? item.calendarName}
                                </button>
                                <span className="text-muted-foreground">·</span>
                                {item.accountId ? (
                                  <Link
                                    to={`/app/contas/${item.accountId}?tab=activity`}
                                    className="text-foreground hover:underline"
                                  >
                                    {item.accountName ?? item.guestCompany}
                                  </Link>
                                ) : (
                                  <span className="text-foreground">{item.guestCompany}</span>
                                )}
                                <span className="text-muted-foreground">· {item.guestName}</span>
                                <Badge
                                  variant={
                                    item.status === "done"
                                      ? "secondary"
                                      : item.status === "no_show" || item.status === "cancelled"
                                        ? "destructive"
                                        : "outline"
                                  }
                                >
                                  {statusLabel(item.status)}
                                </Badge>
                                {item.externalProvider ? (
                                  <Badge variant="outline" className="text-xs">
                                    {providerLabel(item.externalProvider, t)}
                                  </Badge>
                                ) : null}
                              </div>
                              <p className="text-xs text-muted-foreground">
                                {item.calendarName} · {t`Host`}: {item.hostName}
                                {item.guestEmail ? ` · ${item.guestEmail}` : ""}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {item.meetingUrl && item.status === "scheduled" ? (
                                <a
                                  href={item.meetingUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  data-testid={`booking-join-${item.id}`}
                                  className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                                >
                                  <ExternalLink size={13} aria-hidden="true" />
                                  <Trans>Join</Trans>
                                </a>
                              ) : null}
                              {item.status === "scheduled" || item.status === "no_show" ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={updatingBookingId === item.id}
                                  onClick={() => void handleStatusChange(item.id, "done")}
                                >
                                  <Check size={14} aria-hidden="true" />
                                  <Trans>Completed</Trans>
                                </Button>
                              ) : null}
                              {item.status === "scheduled" ? (
                                <>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={updatingBookingId === item.id}
                                    onClick={() => void handleStatusChange(item.id, "no_show")}
                                  >
                                    <UserX size={14} aria-hidden="true" />
                                    <Trans>No-show</Trans>
                                  </Button>
                                  <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label={t`Cancel meeting`}
                                    disabled={updatingBookingId === item.id}
                                    onClick={() => void handleStatusChange(item.id, "cancelled")}
                                  >
                                    <X size={14} aria-hidden="true" />
                                  </Button>
                                </>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Shareable Booking Links */}
      <section aria-label={t`Booking calendars`} className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-foreground">
            <Trans>Booking links</Trans>
          </h2>
        </div>

        {!loading && calendars.length === 0 ? (
          <EmptyState
            icon={<Calendar aria-hidden="true" />}
            title={<Trans>No booking calendar yet</Trans>}
            description={
              <Trans>
                Create a link so prospects can pick an open slot and land straight on your accounts.
              </Trans>
            }
            action={
              <Button
                onClick={() => {
                  setEditingInitial(emptyCalendarForm(me?.userId));
                  setEditorOpen(true);
                }}
              >
                <Trans>New calendar</Trans>
              </Button>
            }
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {calendars.map((cal) => (
              <article
                key={cal.id}
                data-testid={`calendar-card-${cal.slug}`}
                className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-medium text-foreground">{cal.name}</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {cal.durationMinutes} min · {cal.timezone}
                      {cal.bufferMinutes > 0 ? ` · +${cal.bufferMinutes}m` : ""}
                    </p>
                  </div>
                  <Badge variant={cal.active ? "secondary" : "outline"}>
                    {cal.active ? <Trans>Active</Trans> : <Trans>Paused</Trans>}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Users size={13} aria-hidden="true" />
                    {cal.hosts.map((h) => h.name).join(", ")}
                  </span>
                  {cal.hosts.length > 1 ? (
                    <Badge variant="outline" className="text-xs">
                      <Trans>Round-robin</Trans>
                    </Badge>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleCopyLink(cal)}
                    data-testid={`copy-link-${cal.slug}`}
                  >
                    {copiedId === cal.id ? (
                      <Check size={14} aria-hidden="true" />
                    ) : (
                      <Copy size={14} aria-hidden="true" />
                    )}
                    {copiedId === cal.id ? <Trans>Copied</Trans> : <Trans>Copy link</Trans>}
                  </Button>
                  <a
                    href={cal.publicPath}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <ExternalLink size={13} aria-hidden="true" />
                    <Trans>Open</Trans>
                  </a>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t`Edit calendar`}
                    className="ml-auto"
                    onClick={() => {
                      setEditingInitial(calendarToForm(cal));
                      setEditorOpen(true);
                    }}
                  >
                    <Pencil size={14} aria-hidden="true" />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={t`Delete calendar`}
                    onClick={() => void handleDeleteCalendar(cal)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <CalendarEditorDialog
        open={editorOpen}
        initial={editingInitial}
        members={members}
        onOpenChange={setEditorOpen}
        onSaved={() => reload()}
      />

      <CreateMeetingDialog
        open={meetingDialogOpen}
        defaultDateKey={anchorDateKey}
        defaultTimezone={displayTimezone}
        connectedCalendars={connectedCalendars}
        onOpenChange={setMeetingDialogOpen}
        onConnectCalendar={openConnectionsFlow}
        onCreated={handleMeetingCreated}
      />

      <MeetingDetailDialog
        booking={selectedBooking}
        busy={Boolean(selectedBooking && updatingBookingId === selectedBooking.id)}
        onClose={() => setSelectedBooking(null)}
        onStatusChange={handleStatusChange}
      />
    </div>
  );
}
