/**
 * External calendar integration via Composio (Google Calendar + Microsoft Outlook/365).
 *
 * Uses the user's own connected account in `connections` (never platform-owned calendar keys).
 * Official Composio v3 toolkit slugs & action slugs verified against the live tool catalog:
 * - Google Calendar (`googlecalendar`):
 *     GOOGLECALENDAR_EVENTS_LIST
 *     GOOGLECALENDAR_CREATE_EVENT
 *     GOOGLECALENDAR_PATCH_EVENT
 *     GOOGLECALENDAR_DELETE_EVENT
 * - Microsoft Outlook / 365 (`outlook` toolkit, single OUTLOOK_ prefix):
 *     OUTLOOK_LIST_EVENTS
 *     OUTLOOK_CALENDAR_CREATE_EVENT (requires time_zone)
 *     OUTLOOK_UPDATE_CALENDAR_EVENT
 *     OUTLOOK_CANCEL_EVENT
 * See https://docs.composio.dev/toolkits/outlook.
 */
import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import type {
  ConnectedCalendarSummary,
  ExternalCalendarEvent,
  ExternalCalendarProvider,
} from "@althius/contracts";
import { localClock, zonedLocalToUtc } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { getLogger } from "@althius/logging";

export const COMPOSIO_CALENDAR_TOOLKITS = {
  googlecalendar: "googlecalendar",
  outlook: "outlook",
} as const;

export const COMPOSIO_CALENDAR_TOOLS = {
  googlecalendar: {
    list: "GOOGLECALENDAR_EVENTS_LIST",
    create: "GOOGLECALENDAR_CREATE_EVENT",
    update: "GOOGLECALENDAR_PATCH_EVENT",
    delete: "GOOGLECALENDAR_DELETE_EVENT",
  },
  outlook: {
    list: "OUTLOOK_LIST_EVENTS",
    create: "OUTLOOK_CALENDAR_CREATE_EVENT",
    update: "OUTLOOK_UPDATE_CALENDAR_EVENT",
    delete: "OUTLOOK_CANCEL_EVENT",
  },
} as const;

export interface CalendarConnection {
  id: string;
  provider: ExternalCalendarProvider;
  /** Raw provider slug stored in `connections.provider` (e.g. `googlecalendar` or `outlook`). */
  rawProvider: string;
  displayName: string;
  providerRef: string | null;
}

export interface ComposioCalendarDeps {
  prisma: Pick<PrismaClient, "connection">;
  composio: () => Promise<Pick<ConnectorProvider, "execute"> | undefined>;
}

const CALL_TIMEOUT_MS = 20_000;
const CACHE_TTL_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 500;

interface CacheEntry {
  fetchedAt: number;
  syncedAt: string;
  events: ExternalCalendarEvent[];
  warning: string | null;
}

const calendarEventsCache = new Map<string, CacheEntry>();

function cacheKey(
  spaceId: string,
  userId: string,
  from: string,
  to: string,
  timezone: string,
): string {
  return `${spaceId}|${userId}|${from}|${to}|${timezone}`;
}

export function invalidateExternalCalendarCache(spaceId?: string, userId?: string): void {
  if (!spaceId) {
    calendarEventsCache.clear();
    return;
  }
  const prefix = userId ? `${spaceId}|${userId}|` : `${spaceId}|`;
  for (const key of calendarEventsCache.keys()) {
    if (key.startsWith(prefix)) calendarEventsCache.delete(key);
  }
}

function normalizeCalendarProvider(raw: string): ExternalCalendarProvider | null {
  const lower = raw.trim().toLowerCase();
  if (lower === "googlecalendar") return "googlecalendar";
  if (lower === "outlook" || lower === "outlookcalendar") return "outlook";
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function buildContext(
  spaceId: string,
  userId: string,
  operationId: string,
  connection: CalendarConnection,
): AdapterContext {
  return {
    operationId,
    traceId: operationId,
    spaceId,
    userId,
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    connectedConnections: [
      {
        id: connection.id,
        connectorId: "composio",
        externalId: connection.rawProvider,
        displayName: connection.displayName,
        ...(connection.providerRef ? { providerRef: connection.providerRef } : {}),
      },
    ],
    connectedProviders: [connection.rawProvider],
  };
}

async function runComposioTool(
  composio: Pick<ConnectorProvider, "execute">,
  tool: string,
  args: Record<string, unknown>,
  context: AdapterContext,
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  try {
    for await (const event of composio.execute(
      { tool, args, executionId: randomUUID() },
      context,
    )) {
      if (event.type === "error") {
        return { ok: false, error: event.message };
      }
      if (event.type === "result") {
        return { ok: true, data: event.data };
      }
    }
    return { ok: false, error: "Composio returned no result." };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Finds all active Google Calendar / Outlook connections owned by `userId` in `spaceId`.
 * Respects tenant + owner scoping; returns at most one active connection per provider (most recent).
 */
export async function findUserCalendarConnections(
  prisma: Pick<PrismaClient, "connection">,
  spaceId: string,
  userId: string,
): Promise<CalendarConnection[]> {
  if (typeof prisma.connection?.findMany !== "function") return [];
  const rows = await prisma.connection.findMany({
    where: {
      spaceId,
      userId,
      connectorId: "composio",
      provider: { in: ["googlecalendar", "outlook", "outlookcalendar"] },
      status: "connected",
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: { id: true, provider: true, displayName: true, providerRef: true },
  });
  const byProvider = new Map<ExternalCalendarProvider, CalendarConnection>();
  for (const row of rows) {
    const provider = normalizeCalendarProvider(row.provider);
    if (!provider || byProvider.has(provider)) continue;
    byProvider.set(provider, {
      id: row.id,
      provider,
      rawProvider: row.provider,
      displayName: row.displayName,
      providerRef: row.providerRef,
    });
  }
  return [...byProvider.values()];
}

function unwrapPayload(raw: unknown, depth = 0): unknown {
  if (depth > 4 || raw === null || raw === undefined) return raw;
  if (typeof raw === "string") {
    try {
      return unwrapPayload(JSON.parse(raw), depth + 1);
    } catch {
      return raw;
    }
  }
  if (isRecord(raw)) {
    if ("response_data" in raw && raw.response_data !== undefined) {
      return unwrapPayload(raw.response_data, depth + 1);
    }
    if (
      "data" in raw &&
      raw.data !== undefined &&
      !("items" in raw) &&
      !("value" in raw) &&
      !("id" in raw)
    ) {
      return unwrapPayload(raw.data, depth + 1);
    }
  }
  return raw;
}

function extractUrlFromText(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const match = text.match(/https?:\/\/[^\s"'<>]+/i);
  if (!match) return null;
  const candidate = match[0].replace(/[).,;]+$/, "");
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.href;
  } catch {
    return null;
  }
  return null;
}

function extractMeetingUrlFromObject(raw: unknown, depth = 0): string | null {
  if (depth > 4 || raw === null || raw === undefined) return null;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return extractMeetingUrlFromObject(parsed, depth + 1);
    } catch {
      return null;
    }
  }
  if (!isRecord(raw)) return null;

  for (const key of [
    "hangoutLink",
    "hangout_link",
    "onlineMeetingUrl",
    "online_meeting_url",
    "joinUrl",
    "join_url",
    "meetingUrl",
    "meeting_url",
    "meetLink",
    "meet_link",
  ]) {
    const candidate = extractUrlFromText(raw[key]);
    if (candidate) return candidate;
  }

  const onlineMeeting = raw.onlineMeeting ?? raw.online_meeting;
  if (isRecord(onlineMeeting)) {
    const join = extractUrlFromText(onlineMeeting.joinUrl ?? onlineMeeting.join_url);
    if (join) return join;
  }

  const conferenceData = raw.conferenceData ?? raw.conference_data;
  if (isRecord(conferenceData) && Array.isArray(conferenceData.entryPoints)) {
    const videoEntry = conferenceData.entryPoints.find(
      (ep) => isRecord(ep) && ep.entryPointType === "video" && typeof ep.uri === "string",
    );
    if (isRecord(videoEntry)) {
      const uri = extractUrlFromText(videoEntry.uri);
      if (uri) return uri;
    }
    for (const ep of conferenceData.entryPoints) {
      if (isRecord(ep)) {
        const uri = extractUrlFromText(ep.uri);
        if (uri) return uri;
      }
    }
  }

  for (const nestedKey of ["response_data", "data", "event", "result"]) {
    if (nestedKey in raw) {
      const found = extractMeetingUrlFromObject(raw[nestedKey], depth + 1);
      if (found) return found;
    }
  }

  if (typeof raw.location === "string") {
    const url = extractUrlFromText(raw.location);
    if (url) return url;
  } else if (isRecord(raw.location)) {
    const url = extractUrlFromText(raw.location.displayName ?? raw.location.locationUri);
    if (url) return url;
  }

  return null;
}

function extractEventIdFromObject(raw: unknown, depth = 0): string | null {
  if (depth > 4 || raw === null || raw === undefined) return null;
  if (typeof raw === "string") {
    try {
      return extractEventIdFromObject(JSON.parse(raw), depth + 1);
    } catch {
      return null;
    }
  }
  if (!isRecord(raw)) return null;
  for (const key of ["id", "event_id", "eventId"]) {
    const val = raw[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  for (const nestedKey of ["response_data", "data", "event", "result"]) {
    if (nestedKey in raw) {
      const found = extractEventIdFromObject(raw[nestedKey], depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function naiveLocalIso(date: Date, timezone: string): string {
  const clock = localClock(date, timezone);
  return `${clock.day}T${clock.time}:00`;
}

function parseGoogleDateTime(
  field: unknown,
  fallbackEnd = false,
): { iso: string; allDay: boolean } | null {
  if (!isRecord(field)) return null;
  if (typeof field.dateTime === "string" && field.dateTime) {
    const parsed = new Date(field.dateTime);
    if (Number.isFinite(parsed.getTime())) {
      return { iso: parsed.toISOString(), allDay: false };
    }
  }
  if (typeof field.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(field.date)) {
    const suffix = fallbackEnd ? "T23:59:59.000Z" : "T00:00:00.000Z";
    const parsed = new Date(`${field.date}${suffix}`);
    if (Number.isFinite(parsed.getTime())) {
      return { iso: parsed.toISOString(), allDay: true };
    }
  }
  return null;
}

function parseOutlookDateTime(field: unknown, fallbackTimezone: string): string | null {
  if (typeof field === "string") {
    const parsed = new Date(field);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
  }
  if (!isRecord(field) || typeof field.dateTime !== "string") return null;
  const raw = field.dateTime.trim();
  if (!raw) return null;
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(raw)) {
    const parsed = new Date(raw);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
  }
  const tz =
    typeof field.timeZone === "string" && field.timeZone.trim()
      ? field.timeZone.trim()
      : fallbackTimezone;
  if (tz.toUpperCase() === "UTC" || tz.toUpperCase() === "GMT") {
    const parsed = new Date(`${raw.replace(/\.\d+$/, "")}Z`);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
  }
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (match?.[1] && match[2]) {
    const converted = zonedLocalToUtc(match[1], match[2], tz);
    if (converted) return converted.toISOString();
  }
  const fallback = new Date(`${raw}Z`);
  return Number.isFinite(fallback.getTime()) ? fallback.toISOString() : null;
}

export function parseGoogleCalendarEvents(raw: unknown): ExternalCalendarEvent[] {
  const payload = unwrapPayload(raw);
  const items = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.items)
      ? payload.items
      : isRecord(payload) && isRecord(payload.data) && Array.isArray(payload.data.items)
        ? payload.data.items
        : [];

  const out: ExternalCalendarEvent[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (item.status === "cancelled") continue;
    const id = typeof item.id === "string" && item.id ? item.id : null;
    const start = parseGoogleDateTime(item.start, false);
    if (!id || !start) continue;
    const end = parseGoogleDateTime(item.end, true) ?? {
      iso: new Date(Date.parse(start.iso) + 30 * 60_000).toISOString(),
      allDay: start.allDay,
    };
    const attendees = Array.isArray(item.attendees)
      ? item.attendees
          .map((a) =>
            isRecord(a) && typeof a.email === "string" ? a.email : typeof a === "string" ? a : null,
          )
          .filter((email): email is string => Boolean(email))
      : [];
    out.push({
      id,
      provider: "googlecalendar",
      title:
        typeof item.summary === "string" && item.summary.trim()
          ? item.summary.trim()
          : "Compromisso",
      startsAt: start.iso,
      endsAt: end.iso,
      allDay: start.allDay,
      meetingUrl: extractMeetingUrlFromObject(item),
      htmlLink: typeof item.htmlLink === "string" ? item.htmlLink : null,
      location:
        typeof item.location === "string" && item.location.trim() ? item.location.trim() : null,
      attendees,
    });
  }
  return out;
}

export function parseOutlookCalendarEvents(
  raw: unknown,
  fallbackTimezone = "UTC",
): ExternalCalendarEvent[] {
  const payload = unwrapPayload(raw);
  const items = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.value)
      ? payload.value
      : isRecord(payload) && Array.isArray(payload.items)
        ? payload.items
        : isRecord(payload) && isRecord(payload.data) && Array.isArray(payload.data.value)
          ? payload.data.value
          : [];

  const out: ExternalCalendarEvent[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (item.isCancelled === true) continue;
    const id = typeof item.id === "string" && item.id ? item.id : null;
    const startsAt = parseOutlookDateTime(item.start, fallbackTimezone);
    if (!id || !startsAt) continue;
    const endsAt =
      parseOutlookDateTime(item.end, fallbackTimezone) ??
      new Date(Date.parse(startsAt) + 30 * 60_000).toISOString();
    const attendees = Array.isArray(item.attendees)
      ? item.attendees
          .map((a) => {
            if (typeof a === "string") return a;
            if (!isRecord(a)) return null;
            if (typeof a.email === "string") return a.email;
            if (isRecord(a.emailAddress) && typeof a.emailAddress.address === "string") {
              return a.emailAddress.address;
            }
            return null;
          })
          .filter((email): email is string => Boolean(email))
      : [];
    const location =
      typeof item.location === "string"
        ? item.location.trim() || null
        : isRecord(item.location) && typeof item.location.displayName === "string"
          ? item.location.displayName.trim() || null
          : null;
    out.push({
      id,
      provider: "outlook",
      title:
        typeof item.subject === "string" && item.subject.trim()
          ? item.subject.trim()
          : "Compromisso",
      startsAt,
      endsAt,
      allDay: Boolean(item.isAllDay),
      meetingUrl: extractMeetingUrlFromObject(item),
      htmlLink: typeof item.webLink === "string" ? item.webLink : null,
      location,
      attendees,
    });
  }
  return out;
}

/**
 * Lists external calendar events for the authenticated user across their connected Google Calendar
 * and/or Outlook accounts, with a 5-minute per-(space, user, range) cache and graceful degradation
 * when no calendar is connected (zero external calls).
 */
export async function listUserExternalCalendarEvents(
  deps: ComposioCalendarDeps,
  input: {
    spaceId: string;
    userId: string;
    from: string;
    to: string;
    timezone?: string | undefined;
    forceRefresh?: boolean | undefined;
    now?: Date | undefined;
  },
): Promise<{
  connectedCalendars: ConnectedCalendarSummary[];
  composioAvailable: boolean;
  events: ExternalCalendarEvent[];
  syncedAt: string | null;
  warning: string | null;
}> {
  const connections = await findUserCalendarConnections(deps.prisma, input.spaceId, input.userId);
  const connectedCalendars: ConnectedCalendarSummary[] = connections.map((c) => ({
    connectionId: c.id,
    provider: c.provider,
    displayName: c.displayName,
  }));

  if (connections.length === 0) {
    const composio = await deps.composio().catch(() => undefined);
    return {
      connectedCalendars: [],
      composioAvailable: Boolean(composio),
      events: [],
      syncedAt: null,
      warning: null,
    };
  }

  const composio = await deps.composio().catch(() => undefined);
  if (!composio) {
    return {
      connectedCalendars,
      composioAvailable: false,
      events: [],
      syncedAt: null,
      warning: null,
    };
  }

  const tz = input.timezone ?? "America/Sao_Paulo";
  const nowMs = (input.now ?? new Date()).getTime();
  const key = cacheKey(input.spaceId, input.userId, input.from, input.to, tz);
  const cached = !input.forceRefresh ? calendarEventsCache.get(key) : undefined;
  if (cached && nowMs - cached.fetchedAt < CACHE_TTL_MS) {
    return {
      connectedCalendars,
      composioAvailable: true,
      events: cached.events,
      syncedAt: cached.syncedAt,
      warning: cached.warning,
    };
  }

  const events: ExternalCalendarEvent[] = [];
  const warnings: string[] = [];

  await Promise.all(
    connections.map(async (connection) => {
      const context = buildContext(input.spaceId, input.userId, "calendar.events.list", connection);
      if (connection.provider === "googlecalendar") {
        const res = await runComposioTool(
          composio,
          COMPOSIO_CALENDAR_TOOLS.googlecalendar.list,
          {
            calendarId: "primary",
            timeMin: input.from,
            timeMax: input.to,
            singleEvents: true,
            orderBy: "startTime",
            maxResults: 100,
          },
          context,
        );
        if (!res.ok) {
          getLogger().warn("google calendar events list failed", {
            spaceId: input.spaceId,
            error: res.error,
          });
          warnings.push("Google Agenda");
          return;
        }
        events.push(...parseGoogleCalendarEvents(res.data));
        return;
      }

      const res = await runComposioTool(
        composio,
        COMPOSIO_CALENDAR_TOOLS.outlook.list,
        {
          user_id: "me",
          filter: `start/dateTime ge '${input.from}' and start/dateTime le '${input.to}'`,
          orderby: ["start/dateTime asc"],
          top: 100,
          timezone: "UTC",
          expand_recurring_events: true,
        },
        context,
      );
      if (!res.ok) {
        getLogger().warn("outlook calendar events list failed", {
          spaceId: input.spaceId,
          error: res.error,
        });
        warnings.push("Outlook");
        return;
      }
      events.push(...parseOutlookCalendarEvents(res.data, "UTC"));
    }),
  );

  events.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const syncedAt = new Date(nowMs).toISOString();
  const warning =
    warnings.length > 0 ? `Não foi possível sincronizar eventos de ${warnings.join(" e ")}.` : null;

  if (calendarEventsCache.size >= MAX_CACHE_ENTRIES) {
    calendarEventsCache.clear();
  }
  calendarEventsCache.set(key, { fetchedAt: nowMs, syncedAt, events, warning });

  return {
    connectedCalendars,
    composioAvailable: true,
    events,
    syncedAt,
    warning,
  };
}

export interface CreateExternalCalendarEventInput {
  spaceId: string;
  userId: string;
  preferredProvider?: ExternalCalendarProvider | undefined;
  title: string;
  description?: string | null | undefined;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  attendees?: Array<{ email: string; name?: string | undefined }> | undefined;
  location?: string | null | undefined;
  generateMeetingLink: boolean;
}

export type CreateExternalCalendarEventResult =
  | {
      ok: true;
      provider: ExternalCalendarProvider;
      externalEventId: string | null;
      meetingUrl: string | null;
    }
  | {
      ok: false;
      reason: "no_connection" | "composio_unavailable" | "provider_error";
      error?: string;
    };

/**
 * Creates a calendar event in the user's connected Google Calendar or Outlook via Composio.
 * When `generateMeetingLink` is true:
 * - Google Calendar: passes `create_meeting_room: true` (Google Meet conferenceData), with graceful
 *   fallback to a standard event if the connected Google account is a personal account without Meet API.
 * - Outlook: passes `is_online_meeting: true` + `online_meeting_provider: "teamsForBusiness"`, with
 *   graceful fallback to a standard event if Teams provisioning is unsupported on the account.
 */
export async function createExternalCalendarEvent(
  deps: ComposioCalendarDeps,
  input: CreateExternalCalendarEventInput,
): Promise<CreateExternalCalendarEventResult> {
  const connections = await findUserCalendarConnections(deps.prisma, input.spaceId, input.userId);
  if (connections.length === 0) {
    return { ok: false, reason: "no_connection" };
  }
  const connection =
    (input.preferredProvider
      ? connections.find((c) => c.provider === input.preferredProvider)
      : undefined) ?? connections[0]!;

  const composio = await deps.composio().catch(() => undefined);
  if (!composio) {
    return { ok: false, reason: "composio_unavailable" };
  }

  const context = buildContext(input.spaceId, input.userId, "calendar.events.create", connection);
  const attendeeEmails = (input.attendees ?? [])
    .map((a) => a.email.trim())
    .filter((email) => email.includes("@"));
  const durationTotalMin = Math.max(
    10,
    Math.round((input.endsAt.getTime() - input.startsAt.getTime()) / 60_000),
  );
  const durationHours = Math.min(24, Math.floor(durationTotalMin / 60));
  const durationMinutes = durationTotalMin % 60;

  if (connection.provider === "googlecalendar") {
    const baseArgs: Record<string, unknown> = {
      calendar_id: "primary",
      summary: input.title,
      start_datetime: naiveLocalIso(input.startsAt, input.timezone),
      timezone: input.timezone,
      event_duration_hour: durationHours,
      event_duration_minutes: durationMinutes,
      ...(input.description ? { description: input.description } : {}),
      ...(input.location ? { location: input.location } : {}),
      ...(attendeeEmails.length > 0 ? { attendees: attendeeEmails } : {}),
      send_updates: true,
      create_meeting_room: input.generateMeetingLink,
    };

    let res = await runComposioTool(
      composio,
      COMPOSIO_CALENDAR_TOOLS.googlecalendar.create,
      baseArgs,
      context,
    );
    if (!res.ok && input.generateMeetingLink && /conference|meet|workspace/i.test(res.error)) {
      res = await runComposioTool(
        composio,
        COMPOSIO_CALENDAR_TOOLS.googlecalendar.create,
        { ...baseArgs, create_meeting_room: false },
        context,
      );
    }
    if (!res.ok) {
      getLogger().warn("google calendar event creation failed", {
        spaceId: input.spaceId,
        error: res.error,
      });
      return { ok: false, reason: "provider_error", error: res.error };
    }
    invalidateExternalCalendarCache(input.spaceId, input.userId);
    return {
      ok: true,
      provider: "googlecalendar",
      externalEventId: extractEventIdFromObject(res.data),
      meetingUrl: extractMeetingUrlFromObject(res.data),
    };
  }

  const outlookArgs: Record<string, unknown> = {
    user_id: "me",
    subject: input.title,
    body: input.description?.trim() || input.title,
    is_html: false,
    start_datetime: naiveLocalIso(input.startsAt, input.timezone),
    end_datetime: naiveLocalIso(input.endsAt, input.timezone),
    time_zone: input.timezone,
    ...(input.location ? { location: input.location } : {}),
    attendees_info: (input.attendees ?? [])
      .filter((a) => a.email.includes("@"))
      .map((a) => ({
        email: a.email.trim(),
        ...(a.name?.trim() ? { name: a.name.trim() } : {}),
        type: "required",
      })),
    is_online_meeting: input.generateMeetingLink,
    ...(input.generateMeetingLink ? { online_meeting_provider: "teamsForBusiness" } : {}),
  };

  let res = await runComposioTool(
    composio,
    COMPOSIO_CALENDAR_TOOLS.outlook.create,
    outlookArgs,
    context,
  );
  if (!res.ok && input.generateMeetingLink && /online|teams|provider/i.test(res.error)) {
    const { online_meeting_provider: _drop, ...fallbackArgs } = outlookArgs;
    res = await runComposioTool(
      composio,
      COMPOSIO_CALENDAR_TOOLS.outlook.create,
      { ...fallbackArgs, is_online_meeting: false },
      context,
    );
  }
  if (!res.ok) {
    getLogger().warn("outlook calendar event creation failed", {
      spaceId: input.spaceId,
      error: res.error,
    });
    return { ok: false, reason: "provider_error", error: res.error };
  }
  invalidateExternalCalendarCache(input.spaceId, input.userId);
  return {
    ok: true,
    provider: "outlook",
    externalEventId: extractEventIdFromObject(res.data),
    meetingUrl: extractMeetingUrlFromObject(res.data),
  };
}

/** Updates an external calendar event's time window after rescheduling (best-effort). */
export async function updateExternalCalendarEvent(
  deps: ComposioCalendarDeps,
  input: {
    spaceId: string;
    userId: string;
    provider: ExternalCalendarProvider;
    externalEventId: string;
    startsAt: Date;
    endsAt: Date;
    timezone: string;
  },
): Promise<boolean> {
  const connections = await findUserCalendarConnections(deps.prisma, input.spaceId, input.userId);
  const connection = connections.find((c) => c.provider === input.provider);
  if (!connection) return false;
  const composio = await deps.composio().catch(() => undefined);
  if (!composio) return false;

  const context = buildContext(input.spaceId, input.userId, "calendar.events.update", connection);
  const res =
    input.provider === "googlecalendar"
      ? await runComposioTool(
          composio,
          COMPOSIO_CALENDAR_TOOLS.googlecalendar.update,
          {
            calendar_id: "primary",
            event_id: input.externalEventId,
            start_time: input.startsAt.toISOString(),
            end_time: input.endsAt.toISOString(),
            timezone: input.timezone,
            send_updates: "all",
          },
          context,
        )
      : await runComposioTool(
          composio,
          COMPOSIO_CALENDAR_TOOLS.outlook.update,
          {
            user_id: "me",
            event_id: input.externalEventId,
            start_datetime: naiveLocalIso(input.startsAt, input.timezone),
            end_datetime: naiveLocalIso(input.endsAt, input.timezone),
            time_zone: input.timezone,
          },
          context,
        );

  if (res.ok) invalidateExternalCalendarCache(input.spaceId, input.userId);
  return res.ok;
}

/** Deletes/cancels an external calendar event when a booking is cancelled (best-effort). */
export async function deleteExternalCalendarEvent(
  deps: ComposioCalendarDeps,
  input: {
    spaceId: string;
    userId: string;
    provider: ExternalCalendarProvider;
    externalEventId: string;
  },
): Promise<boolean> {
  const connections = await findUserCalendarConnections(deps.prisma, input.spaceId, input.userId);
  const connection = connections.find((c) => c.provider === input.provider);
  if (!connection) return false;
  const composio = await deps.composio().catch(() => undefined);
  if (!composio) return false;

  const context = buildContext(input.spaceId, input.userId, "calendar.events.delete", connection);
  const res =
    input.provider === "googlecalendar"
      ? await runComposioTool(
          composio,
          COMPOSIO_CALENDAR_TOOLS.googlecalendar.delete,
          {
            calendar_id: "primary",
            event_id: input.externalEventId,
          },
          context,
        )
      : await runComposioTool(
          composio,
          COMPOSIO_CALENDAR_TOOLS.outlook.delete,
          {
            user_id: "me",
            event_id: input.externalEventId,
          },
          context,
        );

  if (res.ok) invalidateExternalCalendarCache(input.spaceId, input.userId);
  return res.ok;
}
