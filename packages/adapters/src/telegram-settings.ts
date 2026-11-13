import { createHmac } from "node:crypto";
import type { SecretStore } from "@althius/adapter-kit";
import type { PrismaClient } from "@althius/db";
import type { MessagingEnvironmentValues } from "./messaging-platforms.js";
import { OperatorKey } from "./operator-key.js";

const TELEGRAM_API = "https://api.telegram.org";

/** The bot's own user name, from Telegram, or nothing when Telegram turns the token away. */
export async function telegramBotUsername(
  token: string,
  fetcher: typeof fetch = fetch,
): Promise<string | undefined> {
  const response = await fetcher(`${TELEGRAM_API}/bot${encodeURIComponent(token)}/getMe`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return undefined;
  const body = (await response.json().catch(() => null)) as {
    ok?: boolean;
    result?: { username?: unknown; is_bot?: unknown };
  } | null;
  const username = body?.ok && body.result?.is_bot ? body.result.username : undefined;
  return typeof username === "string" && username ? username : undefined;
}

/**
 * The token of the deployment's Telegram bot, saved by an admin from the app and kept in the vault like the other
 * operator keys. Saving checks it with Telegram first.
 */
export function telegramSettings(
  prisma: PrismaClient,
  secrets: SecretStore,
  options: { fetch?: typeof fetch } = {},
): OperatorKey {
  return new OperatorKey(prisma, secrets, {
    providerId: "telegram",
    verify: async (token) => Boolean(await telegramBotUsername(token, options.fetch)),
  });
}

/**
 * The secret Telegram sends with every webhook post, worked out from the token so it is never stored or typed: without
 * one the adapter would accept unsigned posts.
 */
export function telegramWebhookSecret(token: string): string {
  return createHmac("sha256", token).update("althius telegram webhook").digest("hex").slice(0, 64);
}

/**
 * The Telegram credentials the vault holds, in the shape the platforms are built from. Nothing when no admin saved a
 * token, or when the environment already names a bot: a deployment configured by its environment keeps it.
 */
export async function telegramFromVault(
  settings: Pick<OperatorKey, "resolve">,
  env: Pick<MessagingEnvironmentValues, "telegramBotToken">,
  fetcher: typeof fetch = fetch,
): Promise<Partial<MessagingEnvironmentValues>> {
  if (env.telegramBotToken) return {};
  const token = await settings.resolve().catch(() => undefined);
  if (!token) return {};
  const username = await telegramBotUsername(token, fetcher).catch(() => undefined);
  return {
    telegramBotToken: token,
    telegramWebhookSecret: telegramWebhookSecret(token),
    ...(username ? { telegramBotUsername: username } : {}),
  };
}
