import { describe, expect, it, vi } from "vitest";
import {
  handleUnipileWebhook,
  parseUnipileEvent,
  signUnipileBody,
  verifyUnipileSignature,
} from "./webhook.js";

const SECRET = "whsec-test";
const NOW = new Date("2026-11-01T12:00:00.000Z");
const T = String(Math.floor(NOW.getTime() / 1000));
const STATE = "0b8f3c2e-5d41-4c0a-9c1b-7e5a1f2d3c4b";

const header = async (body: string, t = T, secret = SECRET) =>
  `t=${t},v0=${await signUnipileBody(body, t, secret)}`;

describe("the signature", () => {
  const body = JSON.stringify({ type: "account.add" });

  it("accepts the one Unipile would send", async () => {
    expect(await verifyUnipileSignature(body, await header(body), SECRET, NOW.getTime())).toBe(
      true,
    );
  });

  it("refuses another secret, a changed body and a malformed header", async () => {
    expect(
      await verifyUnipileSignature(body, await header(body, T, "other"), SECRET, NOW.getTime()),
    ).toBe(false);
    expect(
      await verifyUnipileSignature(`${body} `, await header(body), SECRET, NOW.getTime()),
    ).toBe(false);
    for (const bad of ["", "nonsense", `t=${T}`, "v0=abc", `t=${T},v0=`]) {
      expect(await verifyUnipileSignature(body, bad, SECRET, NOW.getTime())).toBe(false);
    }
  });

  it("refuses a signature more than five minutes away from now", async () => {
    const old = String(Math.floor(NOW.getTime() / 1000) - 6 * 60);
    const future = String(Math.floor(NOW.getTime() / 1000) + 6 * 60);
    expect(await verifyUnipileSignature(body, await header(body, old), SECRET, NOW.getTime())).toBe(
      false,
    );
    expect(
      await verifyUnipileSignature(body, await header(body, future), SECRET, NOW.getTime()),
    ).toBe(false);
    const recent = String(Math.floor(NOW.getTime() / 1000) - 4 * 60);
    expect(
      await verifyUnipileSignature(body, await header(body, recent), SECRET, NOW.getTime()),
    ).toBe(true);
  });
});

describe("reading an event", () => {
  it("reads a new connection with the attempt it belongs to", () => {
    expect(
      parseUnipileEvent({
        type: "account.add",
        account_id: "uni-1",
        payload: { state: STATE, account: { provider: "LINKEDIN" } },
      }),
    ).toEqual({
      kind: "connection",
      accountId: "uni-1",
      attemptId: STATE,
      provider: "LINKEDIN",
      reconnect: false,
      ready: true,
    });
  });

  it("reads a reconnection, and WhatsApp as not ready until its first sync is done", () => {
    expect(
      parseUnipileEvent({
        type: "account.reconnect",
        account_id: "uni-1",
        payload: { state: STATE, account: { provider: "GOOGLE" } },
      }),
    ).toMatchObject({ kind: "connection", reconnect: true, ready: true });
    expect(
      parseUnipileEvent({
        type: "account.add",
        account_id: "uni-2",
        payload: { state: STATE, account: { provider: "WHATSAPP" } },
      }),
    ).toMatchObject({ ready: false });
    expect(
      parseUnipileEvent({
        type: "account.add",
        account_id: "uni-2",
        payload: {
          state: STATE,
          account: { provider: "WHATSAPP", initial_sync: { status: "completed" } },
        },
      }),
    ).toMatchObject({ ready: true });
  });

  it.each([
    ["account.initial_sync.completed", "connected"],
    ["account.status.running", "connected"],
    ["account.status.disconnected", "attention"],
    ["account.status.errored", "attention"],
    ["account.remove", "attention"],
  ])("reads %s as %s", (type, status) => {
    expect(parseUnipileEvent({ type, account_id: "uni-1" })).toEqual({
      kind: "account_status",
      accountId: "uni-1",
      status,
    });
  });

  it("ignores what it cannot use, with the reason", () => {
    expect(parseUnipileEvent({})).toMatchObject({ kind: "ignore", reason: "invalid_payload" });
    expect(parseUnipileEvent({ type: "account.add" })).toMatchObject({ reason: "invalid_payload" });
    expect(parseUnipileEvent({ type: "something.else", account_id: "a" })).toMatchObject({
      kind: "ignore",
      reason: "unknown_event",
    });
    expect(
      parseUnipileEvent({ type: "account.add", account_id: "a", payload: { state: "not-a-uuid" } }),
    ).toMatchObject({ kind: "ignore", reason: "incomplete_payload" });
  });
});

describe("the webhook", () => {
  const db = () => ({
    completeAttempt: vi.fn(async () => "completed" as const),
    applyStatus: vi.fn(async () => ({ changed: true, lost: false })),
  });
  const connection = JSON.stringify({
    type: "account.add",
    account_id: "uni-1",
    payload: { state: STATE, account: { provider: "GOOGLE" } },
  });

  it("answers 401 before reading anything when the signature is missing, wrong or the secret is absent", async () => {
    const store = db();
    const none = await handleUnipileWebhook({
      rawBody: connection,
      signature: null,
      secret: SECRET,
      db: store,
      now: NOW,
    });
    const wrong = await handleUnipileWebhook({
      rawBody: connection,
      signature: await header(connection, T, "other"),
      secret: SECRET,
      db: store,
      now: NOW,
    });
    const noSecret = await handleUnipileWebhook({
      rawBody: connection,
      signature: await header(connection),
      secret: null,
      db: store,
      now: NOW,
    });
    expect([none.status, wrong.status, noSecret.status]).toEqual([401, 401, 401]);
    expect(store.completeAttempt).not.toHaveBeenCalled();
    expect(store.applyStatus).not.toHaveBeenCalled();
  });

  it("finishes a connection for the attempt it names", async () => {
    const store = db();
    const result = await handleUnipileWebhook({
      rawBody: connection,
      signature: await header(connection),
      secret: SECRET,
      db: store,
      now: NOW,
    });
    expect(result).toEqual({ status: 200, body: { outcome: "completed" } });
    expect(store.completeAttempt).toHaveBeenCalledWith({
      attemptId: STATE,
      unipileAccountId: "uni-1",
      ready: true,
    });
  });

  it("applies the status of an account", async () => {
    const store = db();
    const body = JSON.stringify({ type: "account.status.errored", account_id: "uni-1" });
    const result = await handleUnipileWebhook({
      rawBody: body,
      signature: await header(body),
      secret: SECRET,
      db: store,
      now: NOW,
    });
    expect(result.status).toBe(200);
    expect(store.applyStatus).toHaveBeenCalledWith("uni-1", "attention");
  });

  it("acknowledges an event it does not handle and refuses a body that is not JSON", async () => {
    const store = db();
    const other = JSON.stringify({ type: "message.new", account_id: "uni-1" });
    expect(
      await handleUnipileWebhook({
        rawBody: other,
        signature: await header(other),
        secret: SECRET,
        db: store,
        now: NOW,
      }),
    ).toEqual({ status: 200, body: { outcome: "ignored" } });
    const text = "not json";
    expect(
      (
        await handleUnipileWebhook({
          rawBody: text,
          signature: await header(text),
          secret: SECRET,
          db: store,
          now: NOW,
        })
      ).status,
    ).toBe(400);
  });
});
