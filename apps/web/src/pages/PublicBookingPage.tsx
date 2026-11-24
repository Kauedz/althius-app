import type {
  BookingSlot,
  PublicBookingCalendar,
  PublicBookingDetail,
  PublicSlotsResponse,
} from "@althius/contracts";
import { BOOKING_API_PATH_PREFIX } from "@althius/contracts";
import { Button, Field, FieldLabel, Input, Textarea } from "@althius/ui-web";
import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  RotateCcw,
  XCircle,
} from "lucide-react";
import type { FormEvent } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AGENDA_ENABLED } from "../lib/features";

function extractSlugFromPath(pathname: string): string {
  const match = pathname.match(/^\/agendar\/([^/?#]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : "";
}

function formatDayHeading(localDate: string): string {
  const [y, m, d] = localDate.split("-").map(Number);
  if (!y || !m || !d) return localDate;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

function formatFullDateTime(iso: string, timezone: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("pt-BR", {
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

async function readJsonSafe<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export interface PublicBookingPageProps {
  slug?: string;
  initialToken?: string | null;
}

/**
 * Unauthenticated, mobile-first public booking page (`/agendar/:slug`).
 * Shows only available slots, collects name/email/company (+ optional phone/notes),
 * and supports token-based cancellation and rescheduling without login.
 */
export function PublicBookingPage(props: PublicBookingPageProps = {}) {
  if (!AGENDA_ENABLED) return null;
  return <PublicBookingPageContent {...props} />;
}

function PublicBookingPageContent({ slug: slugProp, initialToken }: PublicBookingPageProps = {}) {
  const slug = slugProp ?? extractSlugFromPath(window.location.pathname);
  const urlToken =
    initialToken !== undefined
      ? initialToken
      : new URLSearchParams(window.location.search).get("token");

  const [manageToken, setManageToken] = useState<string | null>(urlToken || null);
  const [calendar, setCalendar] = useState<PublicBookingCalendar | null>(null);
  const [slots, setSlots] = useState<BookingSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedDay, setSelectedDay] = useState<string>("");
  const [selectedSlot, setSelectedSlot] = useState<BookingSlot | null>(null);

  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestCompany, setGuestCompany] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [booking, setBooking] = useState<PublicBookingDetail | null>(null);
  const [rescheduling, setRescheduling] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [busyAction, setBusyAction] = useState(false);

  const loadSlots = useCallback(
    async (excludeToken?: string | null) => {
      if (!slug) {
        setNotFound(true);
        setLoading(false);
        return;
      }
      const query = new URLSearchParams({ days: "21" });
      if (excludeToken) query.set("excludeToken", excludeToken);
      const res = await fetch(
        `${BOOKING_API_PATH_PREFIX}/${encodeURIComponent(slug)}?${query.toString()}`,
        { cache: "no-store" },
      );
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      const data = await readJsonSafe<PublicSlotsResponse & { message?: string }>(res);
      if (!res.ok || !data?.calendar) {
        setError(data?.message ?? "Não foi possível carregar os horários disponíveis.");
        return;
      }
      setCalendar(data.calendar);
      setSlots(data.slots);
      setSelectedDay((prev) => {
        if (prev && data.slots.some((s) => s.localDate === prev)) return prev;
        return data.slots[0]?.localDate ?? "";
      });
    },
    [slug],
  );

  const loadManagedBooking = useCallback(
    async (token: string) => {
      const res = await fetch(
        `${BOOKING_API_PATH_PREFIX}/${encodeURIComponent(slug)}/manage/${encodeURIComponent(token)}`,
        { cache: "no-store" },
      );
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      const data = await readJsonSafe<{ booking?: PublicBookingDetail; message?: string }>(res);
      if (!res.ok || !data?.booking) {
        setError(data?.message ?? "Não foi possível carregar os dados do agendamento.");
        return;
      }
      setBooking(data.booking);
    },
    [slug],
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setNotFound(false);
    void (async () => {
      try {
        if (manageToken) {
          await loadManagedBooking(manageToken);
        } else {
          await loadSlots();
        }
      } catch {
        if (active) setError("Não foi possível conectar ao servidor. Tente novamente.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [manageToken, loadManagedBooking, loadSlots]);

  const daysWithSlots = useMemo(() => {
    const map = new Map<string, BookingSlot[]>();
    for (const slot of slots) {
      const list = map.get(slot.localDate) ?? [];
      list.push(slot);
      map.set(slot.localDate, list);
    }
    return map;
  }, [slots]);

  const orderedDays = useMemo(() => [...daysWithSlots.keys()], [daysWithSlots]);
  const daySlots = selectedDay ? (daysWithSlots.get(selectedDay) ?? []) : [];

  async function handleConfirmBooking(event: FormEvent) {
    event.preventDefault();
    if (!selectedSlot || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`${BOOKING_API_PATH_PREFIX}/${encodeURIComponent(slug)}/book`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          startsAt: selectedSlot.startsAt,
          guestName: guestName.trim(),
          guestEmail: guestEmail.trim(),
          guestCompany: guestCompany.trim(),
          ...(guestPhone.trim() ? { guestPhone: guestPhone.trim() } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        }),
      });
      const data = await readJsonSafe<{ booking?: PublicBookingDetail; message?: string }>(res);
      if (!res.ok || !data?.booking) {
        setError(data?.message ?? "Não foi possível concluir o agendamento.");
        if (res.status === 409) {
          setSelectedSlot(null);
          await loadSlots();
        }
        return;
      }
      setBooking(data.booking);
      if (data.booking.manageToken) {
        setManageToken(data.booking.manageToken);
        const nextUrl = `${window.location.pathname}?token=${encodeURIComponent(data.booking.manageToken)}`;
        window.history.replaceState(null, "", nextUrl);
      }
    } catch {
      setError("Não foi possível enviar o agendamento. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  }

  async function openReschedule() {
    setError(null);
    setCancelling(false);
    setSelectedSlot(null);
    setRescheduling(true);
    setBusyAction(true);
    try {
      await loadSlots(manageToken);
    } finally {
      setBusyAction(false);
    }
  }

  async function handleRescheduleConfirm() {
    if (!selectedSlot || !manageToken || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await fetch(
        `${BOOKING_API_PATH_PREFIX}/${encodeURIComponent(slug)}/manage/${encodeURIComponent(manageToken)}/reschedule`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ startsAt: selectedSlot.startsAt }),
        },
      );
      const data = await readJsonSafe<{ booking?: PublicBookingDetail; message?: string }>(res);
      if (!res.ok || !data?.booking) {
        setError(data?.message ?? "Não foi possível remarcar este horário.");
        if (res.status === 409) {
          setSelectedSlot(null);
          await loadSlots(manageToken);
        }
        return;
      }
      setBooking(data.booking);
      setRescheduling(false);
      setSelectedSlot(null);
    } catch {
      setError("Não foi possível remarcar. Tente novamente.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleCancelConfirm(event: FormEvent) {
    event.preventDefault();
    if (!manageToken || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await fetch(
        `${BOOKING_API_PATH_PREFIX}/${encodeURIComponent(slug)}/manage/${encodeURIComponent(manageToken)}/cancel`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(cancelReason.trim() ? { reason: cancelReason.trim() } : {}),
        },
      );
      const data = await readJsonSafe<{ booking?: PublicBookingDetail; message?: string }>(res);
      if (!res.ok || !data?.booking) {
        setError(data?.message ?? "Não foi possível cancelar o agendamento.");
        return;
      }
      setBooking(data.booking);
      setCancelling(false);
    } catch {
      setError("Não foi possível cancelar. Tente novamente.");
    } finally {
      setBusyAction(false);
    }
  }

  function startNewBooking() {
    setBooking(null);
    setManageToken(null);
    setRescheduling(false);
    setCancelling(false);
    setSelectedSlot(null);
    window.history.replaceState(null, "", window.location.pathname);
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
        <p className="text-sm text-muted-foreground">Carregando agenda…</p>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
        <section className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center">
          <h1 className="text-lg font-medium">Agenda indisponível</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Este link de agendamento não existe ou foi desativado.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:py-12">
      <div className="mx-auto w-full max-w-2xl">
        {booking ? (
          <section
            data-testid="booking-confirmed"
            className="rounded-2xl border border-border bg-card p-6 sm:p-8"
          >
            <div className="flex items-start gap-3">
              {booking.status === "cancelled" ? (
                <XCircle
                  size={24}
                  className="mt-0.5 shrink-0 text-destructive"
                  aria-hidden="true"
                />
              ) : (
                <CheckCircle2
                  size={24}
                  className="mt-0.5 shrink-0 text-success"
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {booking.spaceName}
                </p>
                <h1 className="mt-1 text-xl font-medium">
                  {booking.status === "cancelled"
                    ? "Reunião cancelada"
                    : booking.status === "done"
                      ? "Reunião realizada"
                      : booking.status === "no_show"
                        ? "Horário encerrado"
                        : "Reunião agendada"}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">{booking.calendarName}</p>
              </div>
            </div>

            <dl className="mt-6 grid gap-3 rounded-xl border border-border bg-muted/30 p-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted-foreground">Horário</dt>
                <dd className="font-medium capitalize">
                  {formatFullDateTime(booking.startsAt, booking.timezone)}
                </dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted-foreground">Fuso</dt>
                <dd>{booking.timezone}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted-foreground">Anfitrião</dt>
                <dd>{booking.hostName}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted-foreground">Convidado</dt>
                <dd>
                  {booking.guestName} · {booking.guestCompany}
                </dd>
              </div>
              {booking.meetingUrl && booking.status === "scheduled" ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <dt className="text-muted-foreground">Link da sala</dt>
                  <dd>
                    <a
                      href={booking.meetingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4"
                    >
                      Entrar na reunião
                      <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  </dd>
                </div>
              ) : null}
            </dl>

            {error ? (
              <p role="alert" className="mt-4 text-sm text-destructive">
                {error}
              </p>
            ) : null}

            {booking.status === "scheduled" && !rescheduling && !cancelling ? (
              <div className="mt-6 flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => void openReschedule()}>
                  <RotateCcw size={15} aria-hidden="true" />
                  Remarcar
                </Button>
                <Button
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  onClick={() => {
                    setError(null);
                    setCancelling(true);
                  }}
                >
                  Cancelar reunião
                </Button>
              </div>
            ) : null}

            {booking.status === "cancelled" ? (
              <div className="mt-6">
                <Button variant="outline" onClick={startNewBooking}>
                  Escolher novo horário
                </Button>
              </div>
            ) : null}

            {rescheduling ? (
              <div className="mt-6 border-t border-border pt-6">
                <h2 className="text-sm font-medium">Escolha o novo horário</h2>
                {orderedDays.length === 0 ? (
                  <p className="mt-3 text-sm text-muted-foreground">
                    Nenhum horário disponível nos próximos dias.
                  </p>
                ) : (
                  <>
                    <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                      {orderedDays.map((day) => (
                        <button
                          key={day}
                          type="button"
                          onClick={() => {
                            setSelectedDay(day);
                            setSelectedSlot(null);
                          }}
                          className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                            selectedDay === day
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background text-foreground hover:bg-muted"
                          }`}
                        >
                          {formatDayHeading(day)}
                        </button>
                      ))}
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                      {daySlots.map((slot) => (
                        <button
                          key={slot.startsAt}
                          type="button"
                          onClick={() => setSelectedSlot(slot)}
                          className={`rounded-lg border px-3 py-2 text-sm tabular-nums transition-colors ${
                            selectedSlot?.startsAt === slot.startsAt
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background text-foreground hover:bg-muted"
                          }`}
                        >
                          {slot.localTime}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    disabled={!selectedSlot || busyAction}
                    onClick={() => void handleRescheduleConfirm()}
                  >
                    {busyAction ? "Salvando…" : "Confirmar novo horário"}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busyAction}
                    onClick={() => {
                      setRescheduling(false);
                      setSelectedSlot(null);
                    }}
                  >
                    Voltar
                  </Button>
                </div>
              </div>
            ) : null}

            {cancelling ? (
              <form onSubmit={handleCancelConfirm} className="mt-6 border-t border-border pt-6">
                <Field>
                  <FieldLabel htmlFor="cancel-reason">Motivo (opcional)</FieldLabel>
                  <Textarea
                    id="cancel-reason"
                    rows={2}
                    maxLength={300}
                    value={cancelReason}
                    onChange={(event) => setCancelReason(event.target.value)}
                    placeholder="Se quiser, conte brevemente o motivo"
                  />
                </Field>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button type="submit" variant="destructive" disabled={busyAction}>
                    {busyAction ? "Cancelando…" : "Confirmar cancelamento"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busyAction}
                    onClick={() => setCancelling(false)}
                  >
                    Voltar
                  </Button>
                </div>
              </form>
            ) : null}
          </section>
        ) : calendar ? (
          <section className="rounded-2xl border border-border bg-card p-6 sm:p-8">
            <header className="border-b border-border pb-5">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {calendar.spaceName}
              </p>
              <h1 className="mt-1 text-2xl font-medium tracking-tight">{calendar.name}</h1>
              {calendar.description ? (
                <p className="mt-2 text-sm text-muted-foreground">{calendar.description}</p>
              ) : null}
              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <Clock size={14} aria-hidden="true" />
                  {calendar.durationMinutes} min
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Globe size={14} aria-hidden="true" />
                  {calendar.timezone}
                </span>
              </div>
            </header>

            {error ? (
              <p role="alert" className="mt-4 text-sm text-destructive">
                {error}
              </p>
            ) : null}

            {!selectedSlot ? (
              <div className="mt-6">
                <h2 className="flex items-center gap-2 text-sm font-medium">
                  <Calendar size={15} aria-hidden="true" />
                  Escolha dia e horário
                </h2>
                {orderedDays.length === 0 ? (
                  <p className="mt-4 rounded-xl border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
                    Não há horários disponíveis nos próximos dias. Tente novamente mais tarde.
                  </p>
                ) : (
                  <>
                    <div
                      role="tablist"
                      aria-label="Dias disponíveis"
                      className="mt-3 flex gap-2 overflow-x-auto pb-1"
                    >
                      {orderedDays.map((day) => (
                        <button
                          key={day}
                          type="button"
                          role="tab"
                          aria-selected={selectedDay === day}
                          onClick={() => setSelectedDay(day)}
                          className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-medium capitalize transition-colors ${
                            selectedDay === day
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-background text-foreground hover:bg-muted"
                          }`}
                        >
                          {formatDayHeading(day)}
                        </button>
                      ))}
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
                      {daySlots.map((slot) => (
                        <button
                          key={slot.startsAt}
                          type="button"
                          data-testid={`slot-${slot.localDate}-${slot.localTime}`}
                          onClick={() => {
                            setError(null);
                            setSelectedSlot(slot);
                          }}
                          className="rounded-lg border border-border bg-background px-3 py-2.5 text-sm font-medium tabular-nums transition-colors hover:border-foreground hover:bg-muted"
                        >
                          {slot.localTime}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ) : (
              <form onSubmit={handleConfirmBooking} className="mt-6 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-4 py-3 text-sm">
                  <span className="font-medium capitalize">
                    {formatFullDateTime(selectedSlot.startsAt, calendar.timezone)}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedSlot(null)}
                  >
                    Trocar horário
                  </Button>
                </div>

                <Field>
                  <FieldLabel htmlFor="guest-name">Seu nome</FieldLabel>
                  <Input
                    id="guest-name"
                    required
                    minLength={2}
                    maxLength={120}
                    autoComplete="name"
                    value={guestName}
                    onChange={(event) => setGuestName(event.target.value)}
                    placeholder="Nome completo"
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="guest-email">E-mail</FieldLabel>
                  <Input
                    id="guest-email"
                    type="email"
                    required
                    maxLength={254}
                    autoComplete="email"
                    value={guestEmail}
                    onChange={(event) => setGuestEmail(event.target.value)}
                    placeholder="voce@empresa.com.br"
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="guest-company">Empresa</FieldLabel>
                  <Input
                    id="guest-company"
                    required
                    minLength={2}
                    maxLength={200}
                    autoComplete="organization"
                    value={guestCompany}
                    onChange={(event) => setGuestCompany(event.target.value)}
                    placeholder="Nome da empresa"
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="guest-phone">Telefone / WhatsApp (opcional)</FieldLabel>
                  <Input
                    id="guest-phone"
                    type="tel"
                    maxLength={40}
                    autoComplete="tel"
                    value={guestPhone}
                    onChange={(event) => setGuestPhone(event.target.value)}
                    placeholder="(11) 99999-9999"
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="guest-notes">Pauta ou observação (opcional)</FieldLabel>
                  <Textarea
                    id="guest-notes"
                    rows={2}
                    maxLength={500}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="Sobre o que você gostaria de conversar?"
                  />
                </Field>

                <div className="mt-2 flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={submitting}
                    onClick={() => setSelectedSlot(null)}
                  >
                    Voltar
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? "Confirmando…" : "Confirmar horário"}
                  </Button>
                </div>
              </form>
            )}
          </section>
        ) : null}
      </div>
    </main>
  );
}
