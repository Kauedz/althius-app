// The Unipile v2 webhook: verify the signature, read the event, and hand what matters to the database. The signature
// is checked BEFORE the event is read. The shape of the events and the signature come from the prototype
// (unipile-account-status/handler.ts and _shared/unipile/events.ts); what the prototype only presumed is marked
// `unconfirmed:`.
import { createHmac, timingSafeEqual } from "node:crypto";

/** How far from now a signed delivery may be, in either direction. */
const SIGNATURE_TOLERANCE_MS = 5 * 60 * 1000;

/** The hex HMAC-SHA256 of `${timestamp}.${rawBody}` with the webhook secret: what Unipile puts in `v0`. */
export async function signUnipileBody(
  rawBody: string,
  timestamp: string,
  secret: string,
): Promise<string> {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

/**
 * unconfirmed: the header is `unipile-signature: t=<epoch seconds>,v0=<hex>`, signed over `${t}.${rawBody}` with the
 * secret Unipile generated when the webhook endpoint was created. Anything else is refused.
 */
export async function verifyUnipileSignature(
  rawBody: string,
  header: string,
  secret: string,
  now: number = Date.now(),
): Promise<boolean> {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(
    header.split(",").map((part) => {
      const at = part.indexOf("=");
      return at < 0 ? [part.trim(), ""] : [part.slice(0, at).trim(), part.slice(at + 1).trim()];
    }),
  ) as Record<string, string>;
  const timestamp = parts.t;
  const provided = parts.v0;
  if (!timestamp || !provided) return false;
  const timestampMs = Number(timestamp) * 1000;
  if (!Number.isFinite(timestampMs) || Math.abs(now - timestampMs) > SIGNATURE_TOLERANCE_MS) {
    return false;
  }
  const expected = Buffer.from(await signUnipileBody(rawBody, timestamp, secret), "utf8");
  const given = Buffer.from(provided, "utf8");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export type UnipileEvent =
  | {
      kind: "connection";
      accountId: string;
      attemptId: string;
      provider: string | null;
      reconnect: boolean;
      /** WhatsApp and IMAP are only ready after their first sync; the other providers already are. */
      ready: boolean;
    }
  | { kind: "account_status"; accountId: string; status: "connected" | "attention" }
  | { kind: "ignore"; reason: "invalid_payload" | "incomplete_payload" | "unknown_event" };

const STATUS_EVENTS: Record<string, "connected" | "attention"> = {
  "account.initial_sync.completed": "connected",
  "account.status.running": "connected",
  "account.status.disconnected": "attention",
  "account.status.errored": "attention",
  "account.remove": "attention",
};

const PROVIDERS_WITH_INITIAL_SYNC = new Set(["whatsapp", "imap"]);
const ATTEMPT_ID = /^[0-9a-f-]{36}$/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" && value ? value : null);

/** Reads an already decoded webhook event. Never throws: what does not fit becomes `ignore` with the reason. */
export function parseUnipileEvent(raw: unknown): UnipileEvent {
  const event = isRecord(raw) ? raw : {};
  const type = text(event.type);
  const accountId = text(event.account_id);
  if (!type || !accountId) return { kind: "ignore", reason: "invalid_payload" };

  if (type === "account.add" || type === "account.reconnect") {
    const payload = isRecord(event.payload) ? event.payload : {};
    const account = isRecord(payload.account) ? payload.account : {};
    const attemptId = typeof payload.state === "string" ? payload.state : "";
    if (!ATTEMPT_ID.test(attemptId)) return { kind: "ignore", reason: "incomplete_payload" };
    const provider = text(account.provider) ?? text(event.account_provider);
    const synced = isRecord(account.initial_sync) && account.initial_sync.status === "completed";
    return {
      kind: "connection",
      accountId,
      attemptId,
      provider,
      reconnect: type === "account.reconnect",
      ready: !PROVIDERS_WITH_INITIAL_SYNC.has((provider ?? "").toLowerCase()) || synced,
    };
  }

  const status = STATUS_EVENTS[type];
  if (status) return { kind: "account_status", accountId, status };
  return { kind: "ignore", reason: "unknown_event" };
}

/** What the webhook needs from the database. */
export interface UnipileWebhookDb {
  completeAttempt(input: {
    attemptId: string;
    unipileAccountId: string;
    ready: boolean;
  }): Promise<"completed" | "ignored">;
  applyStatus(
    unipileAccountId: string,
    status: "connected" | "attention",
  ): Promise<{ changed: boolean; lost: boolean }>;
}

/**
 * The whole webhook, from the raw request to the answer. 401 before anything is read when the signature is missing,
 * wrong or old; 400 for a body that is not JSON; 200 for everything else, handled or not, so Unipile does not retry
 * what we will never use.
 */
export async function handleUnipileWebhook(input: {
  rawBody: string;
  signature: string | null;
  secret: string | null;
  db: UnipileWebhookDb;
  now?: Date;
}): Promise<{ status: number; body: { outcome: string } }> {
  const { rawBody, signature, secret, db } = input;
  if (
    !secret ||
    !signature ||
    !(await verifyUnipileSignature(rawBody, signature, secret, (input.now ?? new Date()).getTime()))
  ) {
    return { status: 401, body: { outcome: "unauthorized" } };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { outcome: "invalid_json" } };
  }
  const event = parseUnipileEvent(parsed);
  if (event.kind === "connection") {
    const outcome = await db.completeAttempt({
      attemptId: event.attemptId,
      unipileAccountId: event.accountId,
      ready: event.ready,
    });
    return { status: 200, body: { outcome } };
  }
  if (event.kind === "account_status") {
    const { changed } = await db.applyStatus(event.accountId, event.status);
    return { status: 200, body: { outcome: changed ? "applied" : "ignored" } };
  }
  return { status: 200, body: { outcome: "ignored" } };
}
