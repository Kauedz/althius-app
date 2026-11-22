import type {
  BookingCalendar,
  BookingStatus,
  MeetingBooking,
  SpaceMemberSummary,
} from "@althius/contracts";
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  NativeSelect,
  NativeSelectOption,
  Switch,
  Textarea,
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
  Pencil,
  Trash2,
  Users,
  UserX,
  X,
} from "lucide-react";
import type { FormEvent } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { EmptyState } from "../../components/list-toolbar";
import { useWorkspaceOwnership } from "../../lib/accounts/use-ownership";
import { useCopyText } from "../../lib/copy-text";
import { AGENDA_ENABLED } from "../../lib/features";
import { rpc } from "../../lib/rpc";
import { errorText } from "../../lib/user-error";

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

function startOfWeekMonday(base: Date): Date {
  const date = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, 0, 0, 0);
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
}

function addDays(base: Date, delta: number): Date {
  const next = new Date(base);
  next.setDate(next.getDate() + delta);
  return next;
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
    if (saving) return;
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
              value={form.meetingUrl}
              onChange={(event) => setForm({ ...form, meetingUrl: event.target.value })}
              placeholder="https://meet.google.com/..."
            />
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
            <Button type="submit" disabled={saving || !form.name.trim()}>
              {saving ? <Trans>Saving…</Trans> : <Trans>Save</Trans>}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Workspace meeting agenda section inside Accounts:
 * manages shareable booking calendars, displays the weekly schedule, and marks attendance.
 */
export function AgendaTab(props: {
  /** Incremented by parent header button to open the new-calendar dialog. */
  createTrigger?: number;
}) {
  if (!AGENDA_ENABLED) return null;
  return <AgendaTabContent {...props} />;
}

function AgendaTabContent({
  createTrigger = 0,
}: {
  /** Incremented by parent header button to open the new-calendar dialog. */
  createTrigger?: number;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n?.locale;
  const { me, members } = useWorkspaceOwnership();
  const [calendars, setCalendars] = useState<BookingCalendar[]>([]);
  const [bookings, setBookings] = useState<MeetingBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [weekStart, setWeekStart] = useState(() => startOfWeekMonday(new Date()));
  const [calendarFilter, setCalendarFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingInitial, setEditingInitial] = useState<CalendarFormState>(() =>
    emptyCalendarForm(),
  );
  const [updatingBookingId, setUpdatingBookingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [, copyText] = useCopyText();

  const weekEnd = useMemo(() => addDays(weekStart, 7), [weekStart]);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [calList, bookingList] = await Promise.all([
        rpc.bookings.calendars.list(),
        rpc.bookings.list({
          from: weekStart.toISOString(),
          to: weekEnd.toISOString(),
          ...(calendarFilter ? { calendarId: calendarFilter } : {}),
          ...(statusFilter !== "all" ? { status: statusFilter as BookingStatus } : {}),
        }),
      ]);
      setCalendars(calList);
      setBookings(bookingList);
    } catch (error) {
      toast.error(errorText(error, t`Could not load agenda`));
    } finally {
      setLoading(false);
    }
  }, [weekStart, weekEnd, calendarFilter, statusFilter, t]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (createTrigger > 0) {
      setEditingInitial(emptyCalendarForm(me?.userId));
      setEditorOpen(true);
    }
  }, [createTrigger, me?.userId]);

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
      await reload();
    } catch (error) {
      toast.error(errorText(error, t`Could not update meeting`));
    } finally {
      setUpdatingBookingId(null);
    }
  }

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  const bookingsByDay = useMemo(() => {
    const map = new Map<string, MeetingBooking[]>();
    for (const item of bookings) {
      const date = new Date(item.startsAt);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return map;
  }, [bookings]);

  const weekHeading = `${weekStart.toLocaleDateString(locale, { day: "2-digit", month: "short" })} – ${addDays(weekStart, 6).toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" })}`;

  return (
    <div className="rk-scroll flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto pr-1">
      {/* Calendars */}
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
                    <Badge variant="outline" className="text-[11px]">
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

      {/* Weekly schedule */}
      <section aria-label={t`Weekly agenda`} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-medium text-foreground">
              <Trans>Week schedule</Trans>
            </h2>
            <span className="text-xs text-muted-foreground">{weekHeading}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
                aria-label={t`Previous week`}
                onClick={() => setWeekStart((d) => addDays(d, -7))}
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setWeekStart(startOfWeekMonday(new Date()))}
              >
                <Trans>Today</Trans>
              </Button>
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={t`Next week`}
                onClick={() => setWeekStart((d) => addDays(d, 7))}
              >
                <ChevronRight size={15} aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>

        {!loading && bookings.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
            <Trans>No meetings scheduled for this week.</Trans>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {weekDays.map((day) => {
              const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
              const items = bookingsByDay.get(key) ?? [];
              if (items.length === 0) return null;
              return (
                <div key={key} className="rounded-xl border border-border bg-card">
                  <h3 className="border-b border-border px-4 py-2 text-xs font-medium text-muted-foreground capitalize">
                    {day.toLocaleDateString(locale, {
                      weekday: "long",
                      day: "2-digit",
                      month: "long",
                    })}
                  </h3>
                  <ul className="divide-y divide-border">
                    {items.map((item) => (
                      <li
                        key={item.id}
                        data-testid={`booking-row-${item.id}`}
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
                              {formatSlotTime(item.startsAt, item.timezone, locale)}
                            </span>
                            {item.accountId ? (
                              <Link
                                to={`/app/contas/${item.accountId}?tab=activity`}
                                className="font-medium text-foreground hover:underline"
                              >
                                {item.accountName ?? item.guestCompany}
                              </Link>
                            ) : (
                              <span className="font-medium text-foreground">
                                {item.guestCompany}
                              </span>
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
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <CalendarEditorDialog
        open={editorOpen}
        initial={editingInitial}
        members={members}
        onOpenChange={setEditorOpen}
        onSaved={reload}
      />
    </div>
  );
}
