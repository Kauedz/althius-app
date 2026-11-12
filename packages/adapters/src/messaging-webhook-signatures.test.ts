import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ChatSdkMessagingSurface } from "./chat-sdk-surface.js";
import { messagingPlatformsFromEnv } from "./messaging-platforms.js";

/**
 * A chat app's webhook is public, so it must refuse a request the app did not sign. These go through the real adapters
 * with fake credentials and send nothing anywhere.
 */
const surface = () =>
  new ChatSdkMessagingSurface(
    messagingPlatformsFromEnv({
      telegramBotToken: "tg-token",
      telegramWebhookSecret: "tg-webhook-secret",
      whatsappAccessToken: "wa-token",
      whatsappPhoneNumberId: "wa-phone-id",
      whatsappAppSecret: "wa-app-secret",
      whatsappVerifyToken: "wa-verify",
    }),
  );

const telegramUpdate = JSON.stringify({ update_id: 1 });
const whatsappBody = JSON.stringify({ object: "whatsapp_business_account", entry: [] });

const telegramRequest = (secret?: string) =>
  new Request("https://example.test/api/v1/messaging/webhook/telegram", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(secret ? { "x-telegram-bot-api-secret-token": secret } : {}),
    },
    body: telegramUpdate,
  });

const whatsappRequest = (signature?: string) =>
  new Request("https://example.test/api/v1/messaging/webhook/whatsapp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(signature ? { "x-hub-signature-256": signature } : {}),
    },
    body: whatsappBody,
  });

describe("telegram webhook", () => {
  it("refuses an update without the secret, or with a wrong one", async () => {
    const mounted = surface();
    for (const secret of [undefined, "wrong-secret", "tg-webhook-secret-extra"]) {
      const response = await mounted.handleWebhook("telegram", telegramRequest(secret));
      expect(response?.status, String(secret)).toBe(401);
    }
  });

  it("gets past the secret check with the right secret", async () => {
    // It goes on to ask Telegram who the bot is, which this offline test cannot answer; what matters is that it is not refused.
    const response = await surface().handleWebhook(
      "telegram",
      telegramRequest("tg-webhook-secret"),
    );
    expect(response?.status).not.toBe(401);
  });
});

describe("whatsapp webhook", () => {
  const sign = (body: string, secret: string) =>
    `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

  it("refuses a post that is unsigned, signed with another secret, or signed for another body", async () => {
    const mounted = surface();
    for (const signature of [
      undefined,
      sign(whatsappBody, "another-secret"),
      sign("{}", "wa-app-secret"),
      "sha256=nothex",
    ]) {
      const response = await mounted.handleWebhook("whatsapp", whatsappRequest(signature));
      expect(response?.status, String(signature)).toBe(401);
    }
  });

  it("accepts a post signed with the app secret", async () => {
    const response = await surface().handleWebhook(
      "whatsapp",
      whatsappRequest(sign(whatsappBody, "wa-app-secret")),
    );
    expect(response?.status).toBe(200);
  });
});
