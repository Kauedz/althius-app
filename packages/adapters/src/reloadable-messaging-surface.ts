import type {
  AdapterContext,
  AdapterDescriptor,
  MessagingInboundEvent,
  MessagingInboundMessage,
  MessagingPlatformDescriptor,
  MessagingSendRequest,
  MessagingSendResult,
  MessagingSurface,
} from "@althius/adapter-kit";
import { getLogger } from "@althius/logging";
import type { MessagingPlatform } from "./chat-sdk-surface.js";
import { ChatSdkMessagingSurface } from "./chat-sdk-surface.js";

/**
 * A messaging surface whose platforms can change while the process runs: an admin saving the deployment's Telegram
 * bot from the app turns it on without a restart. Every call goes to the surface built last; a reload builds a new one
 * from `build`, hands it the inbound sink, starts it when this one was started (only the process that receives polls
 * Telegram), and stops the one it replaces. Reloads run one at a time.
 */
export class ReloadableMessagingSurface implements MessagingSurface {
  private current: MessagingSurface;
  private sink: ((event: MessagingInboundEvent) => Promise<void>) | undefined;
  private started = false;
  private reloading: Promise<void> = Promise.resolve();

  constructor(
    private readonly build: () => Promise<MessagingSurface>,
    initial: MessagingSurface,
  ) {
    this.current = initial;
  }

  /** Builds the surface again from what is configured now. A failed build keeps the one there was. */
  reload(): Promise<void> {
    this.reloading = this.reloading.then(async () => {
      let next: MessagingSurface;
      try {
        next = await this.build();
      } catch (error) {
        getLogger().error("messaging reload failed; keeping the platforms there were", error);
        return;
      }
      if (this.sink) next.onInbound(this.sink);
      const previous = this.current;
      // The one before lets go first: Telegram allows a single getUpdates per bot.
      if (this.started) await previous.shutdown?.().catch(() => undefined);
      this.current = next;
      if (this.started) {
        await next.initialize?.().catch((error: unknown) => {
          getLogger().error("messaging start after reload failed", error);
        });
      }
    });
    return this.reloading;
  }

  describe(): AdapterDescriptor<{ providers: string[] }> {
    return this.current.describe();
  }

  platforms(): MessagingPlatformDescriptor[] {
    return this.current.platforms();
  }

  handleWebhook(provider: string, request: Request): Promise<Response> | null {
    return this.current.handleWebhook(provider, request);
  }

  onInbound(sink: (event: MessagingInboundEvent) => Promise<void>): void {
    this.sink = sink;
    this.current.onInbound(sink);
  }

  sendToThread(
    request: MessagingSendRequest,
    context: AdapterContext,
  ): Promise<MessagingSendResult> {
    return this.current.sendToThread(request, context);
  }

  openDirectThread(provider: string, address: string, context: AdapterContext): Promise<string> {
    return this.current.openDirectThread(provider, address, context);
  }

  acknowledge(threadId: string, handle: string, context: AdapterContext): Promise<void> {
    return this.current.acknowledge(threadId, handle, context);
  }

  async fetchThreadHistory(
    threadId: string,
    options: { before: string; limit: number },
    context: AdapterContext,
  ): Promise<MessagingInboundMessage[]> {
    return (await this.current.fetchThreadHistory?.(threadId, options, context)) ?? [];
  }

  async initialize(): Promise<void> {
    this.started = true;
    await this.reloading;
    await this.current.initialize?.();
  }

  async shutdown(): Promise<void> {
    this.started = false;
    await this.reloading;
    await this.current.shutdown?.();
  }
}

/** A surface with no platform yet: it hosts no webhook and cannot send, until a reload brings one. */
export function emptyMessagingSurface(): MessagingSurface {
  const none = (): never => {
    throw new Error("No messaging platform is set up");
  };
  return {
    describe: () => ({
      id: "none",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { providers: [] },
    }),
    platforms: () => [],
    handleWebhook: () => null,
    onInbound: () => undefined,
    sendToThread: async () => none(),
    openDirectThread: async () => none(),
    acknowledge: async () => undefined,
  };
}

/**
 * The deployment's messaging surface: the platforms its environment sets up, plus the Telegram bot an admin saved in
 * the app, built again by `reload()` when that changes.
 */
export function deploymentMessaging(input: {
  /** The platforms of the environment alone, known at once. */
  initial: MessagingPlatform[];
  /** The platforms of the environment and the vault, read again on each reload. */
  build: () => Promise<MessagingPlatform[]>;
  /** Surfaces of their own, such as the WhatsApp line through the Matrix bridge, read again on each reload. */
  extra?: () => Promise<MessagingSurface[]>;
}): ReloadableMessagingSurface {
  const surfaceOf = (platforms: MessagingPlatform[]): MessagingSurface =>
    platforms.length > 0 ? new ChatSdkMessagingSurface(platforms) : emptyMessagingSurface();
  return new ReloadableMessagingSurface(async () => {
    const [platforms, extra] = await Promise.all([
      input.build(),
      input.extra?.() ?? Promise.resolve([]),
    ]);
    // A provider the environment already hosts keeps it: the extra surfaces only add what is missing.
    const hosted = new Set(platforms.map((platform) => platform.provider));
    const added = extra.filter((part) =>
      part.platforms().every((platform) => !hosted.has(platform.provider)),
    );
    return combineMessagingSurfaces([surfaceOf(platforms), ...added]);
  }, surfaceOf(input.initial));
}

/** The realtime topic a process publishes when it saved the Telegram bot, so the others reload theirs. */
export const MESSAGING_CONFIG_TOPIC = "messaging:config";

/**
 * Reloads `surface` whenever another process says the messaging set-up changed. The payload names the process that
 * changed it, which has already reloaded its own.
 */
export async function reloadOnConfigChange(
  realtime: {
    subscribe(topic: string, onMessage: (payload: string) => void): Promise<() => Promise<void>>;
  },
  surface: Pick<ReloadableMessagingSurface, "reload">,
  self: string,
): Promise<(() => Promise<void>) | undefined> {
  return realtime
    .subscribe(MESSAGING_CONFIG_TOPIC, (payload) => {
      if (payload !== self) void surface.reload();
    })
    .catch(() => undefined);
}

/**
 * Several surfaces as one: each provider is hosted by the first surface that lists it, and a conversation goes to the
 * surface of the provider its id starts with.
 */
export function combineMessagingSurfaces(parts: MessagingSurface[]): MessagingSurface {
  if (parts.length === 1 && parts[0]) return parts[0];
  const hostOf = (provider: string) =>
    parts.find((part) => part.platforms().some((platform) => platform.provider === provider));
  const hostOfThread = (threadId: string) => hostOf(threadId.slice(0, threadId.indexOf(":")));
  const none = (): never => {
    throw new Error("No messaging platform hosts this conversation");
  };
  return {
    describe: () => ({
      id: "combined",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      capabilities: { providers: parts.flatMap((part) => part.describe().capabilities.providers) },
    }),
    platforms: () => {
      const seen = new Set<string>();
      return parts.flatMap((part) =>
        part
          .platforms()
          .filter((platform) => !seen.has(platform.provider) && seen.add(platform.provider)),
      );
    },
    handleWebhook: (provider, request) =>
      hostOf(provider)?.handleWebhook(provider, request) ?? null,
    onInbound: (sink) => {
      for (const part of parts) part.onInbound(sink);
    },
    sendToThread: async (request, context) =>
      (hostOfThread(request.threadId) ?? none()).sendToThread(request, context),
    openDirectThread: async (provider, address, context) =>
      (hostOf(provider) ?? none()).openDirectThread(provider, address, context),
    acknowledge: async (threadId, handle, context) =>
      hostOfThread(threadId)?.acknowledge(threadId, handle, context),
    fetchThreadHistory: async (threadId, options, context) =>
      (await hostOfThread(threadId)?.fetchThreadHistory?.(threadId, options, context)) ?? [],
    initialize: async () => {
      await Promise.all(parts.map((part) => part.initialize?.()));
    },
    shutdown: async () => {
      await Promise.all(parts.map((part) => part.shutdown?.()));
    },
  };
}
