import type { MessagingSurface } from "@althius/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import {
  emptyMessagingSurface,
  MESSAGING_CONFIG_TOPIC,
  ReloadableMessagingSurface,
  reloadOnConfigChange,
} from "./reloadable-messaging-surface.js";
import { telegramFromVault, telegramSettings, telegramWebhookSecret } from "./telegram-settings.js";

function surface(providers: string[], calls: string[] = []): MessagingSurface {
  const name = providers.join(",") || "none";
  return {
    ...emptyMessagingSurface(),
    platforms: () =>
      providers.map((provider) => ({
        provider,
        capabilities: { direct: true, groups: false, receipt: null },
      })) as never,
    onInbound: () => calls.push(`sink ${name}`),
    initialize: async () => {
      calls.push(`start ${name}`);
    },
    shutdown: async () => {
      calls.push(`stop ${name}`);
    },
  };
}

describe("a messaging surface that reloads", () => {
  it("serves the platforms built last, without a restart", async () => {
    const reloadable = new ReloadableMessagingSurface(
      async () => surface(["telegram"]),
      surface([]),
    );
    expect(reloadable.platforms()).toEqual([]);
    await reloadable.reload();
    expect(reloadable.platforms().map((platform) => platform.provider)).toEqual(["telegram"]);
  });

  it("stops the surface it replaces before starting the new one, and hands it the inbound sink", async () => {
    const calls: string[] = [];
    const reloadable = new ReloadableMessagingSurface(
      async () => surface(["telegram"], calls),
      surface([], calls),
    );
    reloadable.onInbound(async () => undefined);
    await reloadable.initialize();
    await reloadable.reload();
    expect(calls).toEqual([
      "sink none",
      "start none",
      "sink telegram",
      "stop none",
      "start telegram",
    ]);
  });

  it("does not start what was never started: a send-only process never polls", async () => {
    const calls: string[] = [];
    const reloadable = new ReloadableMessagingSurface(
      async () => surface(["telegram"], calls),
      surface([], calls),
    );
    await reloadable.reload();
    expect(calls).toEqual([]);
  });

  it("keeps the platforms there were when the new ones cannot be built", async () => {
    const reloadable = new ReloadableMessagingSurface(
      async () => {
        throw new Error("vault unreachable");
      },
      surface(["telegram"]),
    );
    await reloadable.reload();
    expect(reloadable.platforms().map((platform) => platform.provider)).toEqual(["telegram"]);
  });

  it("reloads when another process changed the set-up, and not for its own notice", async () => {
    let listener: ((payload: string) => void) | undefined;
    const realtime = {
      subscribe: vi.fn(async (topic: string, onMessage: (payload: string) => void) => {
        expect(topic).toBe(MESSAGING_CONFIG_TOPIC);
        listener = onMessage;
        return async () => undefined;
      }),
    };
    const reload = vi.fn(async () => undefined);
    await reloadOnConfigChange(realtime, { reload }, "api-1");
    listener?.("api-1");
    expect(reload).not.toHaveBeenCalled();
    listener?.("api-2");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("has no webhook and cannot send while nothing is set up", async () => {
    const empty = emptyMessagingSurface();
    expect(empty.handleWebhook("telegram", new Request("https://example.test"))).toBeNull();
    await expect(empty.openDirectThread("telegram", "x", {} as never)).rejects.toThrow();
  });
});

describe("the Telegram bot saved in the app", () => {
  const telegram = (answer: unknown, status = 200) =>
    vi.fn(async () => new Response(JSON.stringify(answer), { status })) as unknown as typeof fetch;

  it("is the token, a webhook secret worked out from it, and the bot's user name", async () => {
    const fetcher = telegram({ ok: true, result: { is_bot: true, username: "althius_bot" } });
    const values = await telegramFromVault({ resolve: async () => "123:abc" }, {}, fetcher);
    expect(values).toEqual({
      telegramBotToken: "123:abc",
      telegramWebhookSecret: telegramWebhookSecret("123:abc"),
      telegramBotUsername: "althius_bot",
    });
    expect(telegramWebhookSecret("123:abc")).toMatch(/^[0-9a-f]{64}$/);
    expect(telegramWebhookSecret("123:abc")).not.toBe(telegramWebhookSecret("123:abd"));
  });

  it("gives way to a bot the environment already names", async () => {
    const resolve = vi.fn(async () => "123:abc");
    expect(await telegramFromVault({ resolve }, { telegramBotToken: "env-token" })).toEqual({});
    expect(resolve).not.toHaveBeenCalled();
  });

  it("is nothing before an admin saves one", async () => {
    expect(await telegramFromVault({ resolve: async () => undefined }, {})).toEqual({});
  });

  it("is saved only when Telegram accepts the token", async () => {
    const put = vi.fn(async () => ({ ciphertext: "c" }));
    const upsert = vi.fn(async () => ({}));
    const prisma = { integrationProviderConfig: { upsert } } as never;
    const secrets = { put } as never;
    const context = {} as never;
    await expect(
      telegramSettings(prisma, secrets, { fetch: telegram({ ok: false }, 401) }).save(
        { token: "bad" },
        context,
      ),
    ).rejects.toThrow("Could not verify this key");
    expect(upsert).not.toHaveBeenCalled();
    await telegramSettings(prisma, secrets, {
      fetch: telegram({ ok: true, result: { is_bot: true, username: "althius_bot" } }),
    }).save({ token: "123:abc" }, context);
    expect(upsert).toHaveBeenCalledTimes(1);
  });
});
