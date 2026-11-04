import type { UnipileWebhookDb } from "@althius/adapters";
import { handleUnipileWebhook } from "@althius/adapters";
import type { Hono } from "hono";
import { readBoundedBody } from "./http-body.js";
import { UNIPILE_WEBHOOK_PATH } from "./routes/sender-accounts.js";

export { UNIPILE_WEBHOOK_PATH };

/** Account and message events are small; a larger body is not Unipile's. */
export const UNIPILE_WEBHOOK_MAX_BODY_BYTES = 512 * 1024;

/**
 * The single place Unipile calls. The signature is checked against the secret saved with the credentials before
 * the event is read; until they are saved, every delivery is refused.
 */
export function mountUnipileWebhook(
  app: Hono,
  deps: {
    settings: { resolve(): Promise<{ webhookSecret: string } | undefined> };
    db: UnipileWebhookDb;
  },
): void {
  app.post(UNIPILE_WEBHOOK_PATH, async (c) => {
    const rawBody = await readBoundedBody(c.req.raw, UNIPILE_WEBHOOK_MAX_BODY_BYTES);
    if (rawBody === null) return c.json({ error: "Payload too large" }, 413);
    const resolved = await deps.settings.resolve();
    const result = await handleUnipileWebhook({
      rawBody,
      signature: c.req.header("unipile-signature") ?? null,
      secret: resolved?.webhookSecret ?? null,
      db: deps.db,
    });
    return c.json(result.body, result.status as 200 | 400 | 401);
  });
}
