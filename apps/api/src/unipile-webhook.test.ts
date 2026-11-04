import { signUnipileBody } from "@althius/adapters";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { mountUnipileWebhook, UNIPILE_WEBHOOK_PATH } from "./unipile-webhook.js";

const SECRET = "whsec-test";
const STATE = "0b8f3c2e-5d41-4c0a-9c1b-7e5a1f2d3c4b";

function setup(secret: string | null = SECRET) {
  const db = {
    completeAttempt: vi.fn(async () => "completed" as const),
    applyStatus: vi.fn(async () => ({ changed: true, lost: false })),
  };
  const app = new Hono();
  mountUnipileWebhook(app, {
    settings: {
      resolve: async () => (secret ? { bridge: {} as never, webhookSecret: secret } : undefined),
    },
    db,
  });
  return { app, db };
}

async function post(app: Hono, body: string, signed = true, secret = SECRET) {
  const t = String(Math.floor(Date.now() / 1000));
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (signed) headers["unipile-signature"] = `t=${t},v0=${await signUnipileBody(body, t, secret)}`;
  return app.request(UNIPILE_WEBHOOK_PATH, { method: "POST", headers, body });
}

const connection = JSON.stringify({
  type: "account.add",
  account_id: "uni-1",
  payload: { state: STATE, account: { provider: "LINKEDIN" } },
});

describe("the Unipile webhook route", () => {
  it("finishes a connection when the signature holds", async () => {
    const { app, db } = setup();
    const res = await post(app, connection);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ outcome: "completed" });
    expect(db.completeAttempt).toHaveBeenCalledWith({
      attemptId: STATE,
      unipileAccountId: "uni-1",
      ready: true,
    });
  });

  it("answers 401, and touches nothing, without a signature or with a wrong one", async () => {
    const { app, db } = setup();
    expect((await post(app, connection, false)).status).toBe(401);
    expect((await post(app, connection, true, "other-secret")).status).toBe(401);
    expect(db.completeAttempt).not.toHaveBeenCalled();
  });

  it("answers 401 while the credentials are not saved yet", async () => {
    const { app } = setup(null);
    expect((await post(app, connection)).status).toBe(401);
  });

  it("refuses a body that is too large before reading it", async () => {
    const { app } = setup();
    const res = await app.request(UNIPILE_WEBHOOK_PATH, {
      method: "POST",
      headers: { "content-length": String(10 * 1024 * 1024) },
      body: "x",
    });
    expect(res.status).toBe(413);
  });
});
