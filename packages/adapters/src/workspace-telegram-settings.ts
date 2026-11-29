import type { AdapterContext, SecretStore } from "@althius/adapter-kit";
import { workspaceTelegramBotName, workspaceTelegramProvider } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { getLogger } from "@althius/logging";
import { z } from "zod";
import type { MessagingEnvironmentValues, TelegramBotCredentials } from "./messaging-platforms.js";
import { telegramBotUsername, telegramWebhookSecret } from "./telegram-settings.js";

const PREFIX = "workspace-telegram:";
const Stored = z.object({ token: z.string().min(1), username: z.string().optional() });

function recordId(spaceId: string): string {
  const clean = spaceId.trim();
  if (!clean) throw new Error("spaceId is required");
  return `${PREFIX}${clean}`;
}

/**
 * Each workspace's own Telegram bot (its token from @BotFather), encrypted in the vault and isolated by space. The
 * token is checked with Telegram on save, never logged, returned, or put in an error message.
 */
export class WorkspaceTelegramSettings {
  constructor(
    private readonly prisma: Pick<PrismaClient, "integrationProviderConfig">,
    private readonly secrets: SecretStore,
    private readonly options: { fetch?: typeof fetch } = {},
  ) {}

  async configured(spaceId: string): Promise<boolean> {
    return Boolean(
      await this.prisma.integrationProviderConfig.findUnique({
        where: { id: recordId(spaceId) },
        select: { id: true },
      }),
    );
  }

  /** The bot's Telegram user name, for the link and the QR code. Never the token. */
  async username(spaceId: string): Promise<string | undefined> {
    const id = recordId(spaceId);
    const row = await this.prisma.integrationProviderConfig.findUnique({ where: { id } });
    if (!row) return undefined;
    try {
      return Stored.parse(JSON.parse(await this.secrets.load(row.ciphertext, id))).username;
    } catch {
      return undefined;
    }
  }

  async save(spaceId: string, input: { token: string }, context: AdapterContext): Promise<void> {
    const id = recordId(spaceId);
    const token = input.token.trim();
    let username: string | undefined;
    try {
      username = token ? await telegramBotUsername(token, this.options.fetch) : undefined;
    } catch {
      username = undefined;
    }
    // Telegram's own answer can carry the token, so only our words leave here.
    if (!username) throw new Error("Telegram did not accept this token");
    const stored = await this.secrets.put(JSON.stringify({ token, username }), context, {
      recordId: id,
    });
    await this.prisma.integrationProviderConfig.upsert({
      where: { id },
      create: { id, ciphertext: stored.ciphertext },
      update: { ciphertext: stored.ciphertext },
    });
  }

  async remove(spaceId: string): Promise<void> {
    await this.prisma.integrationProviderConfig.deleteMany({ where: { id: recordId(spaceId) } });
  }

  /** The space whose own bot mounts under this provider id, if any. */
  async spaceIdForProvider(provider: string): Promise<string | undefined> {
    const rows = await this.prisma.integrationProviderConfig.findMany({
      where: { id: { startsWith: PREFIX } },
      select: { id: true },
    });
    for (const row of rows) {
      const spaceId = row.id.slice(PREFIX.length);
      if (workspaceTelegramProvider(spaceId) === provider) return spaceId;
    }
    return undefined;
  }

  /** Every workspace's bot, in the shape the messaging platforms are built from. A row that fails to open is skipped. */
  async bots(): Promise<TelegramBotCredentials[]> {
    const rows = await this.prisma.integrationProviderConfig.findMany({
      where: { id: { startsWith: PREFIX } },
    });
    const bots: TelegramBotCredentials[] = [];
    for (const row of rows) {
      const spaceId = row.id.slice(PREFIX.length);
      try {
        const { token, username } = Stored.parse(
          JSON.parse(await this.secrets.load(row.ciphertext, row.id)),
        );
        bots.push({
          name: workspaceTelegramBotName(spaceId),
          botToken: token,
          webhookSecret: telegramWebhookSecret(token),
          ...(username ? { username } : {}),
        });
      } catch {
        getLogger().warn("skipping a workspace Telegram bot that could not be read", {
          provider: workspaceTelegramProvider(spaceId),
        });
      }
    }
    return bots;
  }
}

/** The environment's platforms plus every workspace's own Telegram bot. */
export async function withWorkspaceTelegramBots<T extends Partial<MessagingEnvironmentValues>>(
  values: T,
  settings: Pick<WorkspaceTelegramSettings, "bots"> | undefined,
): Promise<T> {
  if (!settings) return values;
  const extra = await settings.bots().catch(() => []);
  if (extra.length === 0) return values;
  return { ...values, telegramBots: [...(values.telegramBots ?? []), ...extra] };
}
