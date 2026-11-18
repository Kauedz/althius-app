import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import type { MarketingPostFormat, MarketingPostPlatform } from "@althius/contracts";
import type { ComposioSchemaGuard } from "./composio-schema-guard.js";

export type MarketingMediaItem = {
  url: string;
  mimeType: string;
};

export type PublishPostActionInput = {
  composio: Pick<ConnectorProvider, "execute">;
  schemaGuard: ComposioSchemaGuard;
  context: AdapterContext;
  platform: MarketingPostPlatform;
  format: MarketingPostFormat;
  externalAccountId: string | null;
  caption: string;
  hashtags: readonly string[];
  media: readonly MarketingMediaItem[];
  sleep?: (ms: number) => Promise<void>;
  pollAttempts?: number;
  pollIntervalMs?: number;
};

export type PublishPostActionResult =
  | { ok: true; externalPostId: string | null; externalUrl: string | null }
  | { ok: false; outcome: "failed" | "uncertain"; error: string };

const DEFAULT_POLL_ATTEMPTS = 10;
const DEFAULT_POLL_INTERVAL_MS = 3_000;
const AMBIGUOUS_ERROR_RE = /\b(5\d\d|timeout|timed out|econnreset|etimedout|network|socket)\b/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function unwrapToolData(raw: unknown): Record<string, unknown> {
  let current: unknown = raw;
  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current === "string") {
      try {
        current = JSON.parse(current);
      } catch {
        return {};
      }
      continue;
    }
    if (
      isRecord(current) &&
      "data" in current &&
      ("successful" in current || "error" in current || "logId" in current)
    ) {
      current = current.data;
      continue;
    }
    if (isRecord(current) && isRecord(current.response_data)) {
      current = current.response_data;
      continue;
    }
    break;
  }
  return isRecord(current) ? current : {};
}

export function formatPostCaption(caption: string, hashtags: readonly string[]): string {
  const base = caption.trim();
  if (hashtags.length === 0) return base;
  const lower = base.toLowerCase();
  const missing = hashtags
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0 && !lower.includes(tag.toLowerCase()));
  if (missing.length === 0) return base;
  return base ? `${base}\n\n${missing.join(" ")}` : missing.join(" ");
}

async function runValidatedTool(input: {
  composio: Pick<ConnectorProvider, "execute">;
  schemaGuard: ComposioSchemaGuard;
  context: AdapterContext;
  tool: string;
  args: Record<string, unknown>;
}): Promise<
  { ok: true; data: Record<string, unknown> } | { ok: false; uncertain: boolean; error: string }
> {
  const schemaCheck = await input.schemaGuard.validate({
    composio: input.composio,
    context: input.context,
    toolSlug: input.tool,
    args: input.args,
  });
  if (!schemaCheck.ok) {
    return { ok: false, uncertain: false, error: schemaCheck.message };
  }

  try {
    for await (const event of input.composio.execute(
      { tool: input.tool, args: input.args, executionId: randomUUID() },
      input.context,
    )) {
      if (event.type === "error") {
        return {
          ok: false,
          uncertain: AMBIGUOUS_ERROR_RE.test(event.message),
          error: event.message,
        };
      }
      if (event.type === "result") {
        return { ok: true, data: unwrapToolData(event.data) };
      }
    }
    return { ok: false, uncertain: true, error: `No result returned from ${input.tool}.` };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, uncertain: AMBIGUOUS_ERROR_RE.test(message), error: message };
  }
}

async function resolveInstagramUserId(
  input: PublishPostActionInput,
): Promise<{ ok: true; igUserId: string } | { ok: false; outcome: "failed"; error: string }> {
  if (input.externalAccountId) return { ok: true, igUserId: input.externalAccountId };
  const info = await runValidatedTool({
    composio: input.composio,
    schemaGuard: input.schemaGuard,
    context: input.context,
    tool: "INSTAGRAM_GET_USER_INFO",
    args: {},
  });
  if (!info.ok) return { ok: false, outcome: "failed", error: info.error };
  const igUserId = asNonEmptyString(info.data.id) ?? asNonEmptyString(info.data.ig_user_id);
  if (!igUserId) {
    return { ok: false, outcome: "failed", error: "Instagram account id could not be resolved." };
  }
  return { ok: true, igUserId };
}

async function pollInstagramContainer(input: {
  composio: Pick<ConnectorProvider, "execute">;
  schemaGuard: ComposioSchemaGuard;
  context: AdapterContext;
  creationId: string;
  sleep: (ms: number) => Promise<void>;
  pollAttempts: number;
  pollIntervalMs: number;
}): Promise<{ ok: true } | { ok: false; outcome: "failed" | "uncertain"; error: string }> {
  for (let attempt = 0; attempt < input.pollAttempts; attempt += 1) {
    const check = await runValidatedTool({
      composio: input.composio,
      schemaGuard: input.schemaGuard,
      context: input.context,
      tool: "INSTAGRAM_GET_POST_STATUS",
      args: { creation_id: input.creationId },
    });
    if (!check.ok) {
      return {
        ok: false,
        outcome: check.uncertain ? "uncertain" : "failed",
        error: check.error,
      };
    }
    const status = asNonEmptyString(check.data.status_code)?.toUpperCase() ?? "";
    if (status === "FINISHED" || status === "PUBLISHED") return { ok: true };
    if (status === "ERROR" || status === "EXPIRED") {
      return {
        ok: false,
        outcome: "failed",
        error: `Instagram container failed with status ${status}.`,
      };
    }
    if (attempt + 1 < input.pollAttempts && input.pollIntervalMs > 0) {
      await input.sleep(input.pollIntervalMs);
    }
  }
  return {
    ok: false,
    outcome: "uncertain",
    error: `Instagram container ${input.creationId} did not finish polling within bounded window.`,
  };
}

async function publishInstagramPost(
  input: PublishPostActionInput,
): Promise<PublishPostActionResult> {
  if (input.media.length === 0) {
    return {
      ok: false,
      outcome: "failed",
      error: "Instagram posts require at least one image or video.",
    };
  }

  const resolvedUser = await resolveInstagramUserId(input);
  if (!resolvedUser.ok) return resolvedUser;
  const igUserId = resolvedUser.igUserId;
  const fullCaption = formatPostCaption(input.caption, input.hashtags);
  const sleep = input.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const pollAttempts = Math.max(1, input.pollAttempts ?? DEFAULT_POLL_ATTEMPTS);
  const pollIntervalMs = Math.max(0, input.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS);

  let creationId: string | null = null;

  if (input.format === "carousel" && input.media.length > 1) {
    const childIds: string[] = [];
    for (const item of input.media.slice(0, 10)) {
      const childRes = await runValidatedTool({
        composio: input.composio,
        schemaGuard: input.schemaGuard,
        context: input.context,
        tool: "INSTAGRAM_CREATE_MEDIA_CONTAINER",
        args: {
          ig_user_id: igUserId,
          image_url: item.url,
          content_type: "carousel_item",
          is_carousel_item: true,
        },
      });
      if (!childRes.ok) {
        return {
          ok: false,
          outcome: childRes.uncertain ? "uncertain" : "failed",
          error: childRes.error,
        };
      }
      const childId =
        asNonEmptyString(childRes.data.id) ?? asNonEmptyString(childRes.data.creation_id);
      if (!childId) {
        return {
          ok: false,
          outcome: "failed",
          error: "Missing creation_id from Instagram carousel item.",
        };
      }
      childIds.push(childId);
    }

    const carouselRes = await runValidatedTool({
      composio: input.composio,
      schemaGuard: input.schemaGuard,
      context: input.context,
      tool: "INSTAGRAM_CREATE_CAROUSEL_CONTAINER",
      args: {
        ig_user_id: igUserId,
        children: childIds,
        caption: fullCaption,
      },
    });
    if (!carouselRes.ok) {
      return {
        ok: false,
        outcome: carouselRes.uncertain ? "uncertain" : "failed",
        error: carouselRes.error,
      };
    }
    creationId =
      asNonEmptyString(carouselRes.data.id) ?? asNonEmptyString(carouselRes.data.creation_id);
  } else {
    const primary = input.media[0]!;
    const isVideo = primary.mimeType.startsWith("video/");
    const createArgs: Record<string, unknown> = {
      ig_user_id: igUserId,
      caption: fullCaption,
      ...(isVideo
        ? { video_url: primary.url, content_type: "reel", media_type: "REELS" }
        : { image_url: primary.url, content_type: "photo" }),
    };
    const createRes = await runValidatedTool({
      composio: input.composio,
      schemaGuard: input.schemaGuard,
      context: input.context,
      tool: "INSTAGRAM_CREATE_MEDIA_CONTAINER",
      args: createArgs,
    });
    if (!createRes.ok) {
      return {
        ok: false,
        outcome: createRes.uncertain ? "uncertain" : "failed",
        error: createRes.error,
      };
    }
    creationId =
      asNonEmptyString(createRes.data.id) ?? asNonEmptyString(createRes.data.creation_id);
  }

  if (!creationId) {
    return {
      ok: false,
      outcome: "failed",
      error: "Instagram did not return a container creation_id.",
    };
  }

  const poll = await pollInstagramContainer({
    composio: input.composio,
    schemaGuard: input.schemaGuard,
    context: input.context,
    creationId,
    sleep,
    pollAttempts,
    pollIntervalMs,
  });
  if (!poll.ok) return poll;

  const publishRes = await runValidatedTool({
    composio: input.composio,
    schemaGuard: input.schemaGuard,
    context: input.context,
    tool: "INSTAGRAM_CREATE_POST",
    args: {
      ig_user_id: igUserId,
      creation_id: creationId,
    },
  });
  if (!publishRes.ok) {
    return {
      ok: false,
      outcome: publishRes.uncertain ? "uncertain" : "failed",
      error: publishRes.error,
    };
  }

  return {
    ok: true,
    externalPostId: asNonEmptyString(publishRes.data.id) ?? creationId,
    externalUrl:
      asNonEmptyString(publishRes.data.permalink) ?? asNonEmptyString(publishRes.data.url),
  };
}

async function resolveLinkedinAuthor(
  input: PublishPostActionInput,
): Promise<{ ok: true; author: string } | { ok: false; outcome: "failed"; error: string }> {
  if (input.externalAccountId) return { ok: true, author: input.externalAccountId };
  const info = await runValidatedTool({
    composio: input.composio,
    schemaGuard: input.schemaGuard,
    context: input.context,
    tool: "LINKEDIN_GET_MY_INFO",
    args: {},
  });
  if (!info.ok) return { ok: false, outcome: "failed", error: info.error };
  const rawId = asNonEmptyString(info.data.id) ?? asNonEmptyString(info.data.sub);
  if (!rawId) {
    return { ok: false, outcome: "failed", error: "LinkedIn author URN could not be resolved." };
  }
  const author = rawId.startsWith("urn:li:") ? rawId : `urn:li:person:${rawId}`;
  return { ok: true, author };
}

async function publishLinkedinPost(
  input: PublishPostActionInput,
): Promise<PublishPostActionResult> {
  const authorRes = await resolveLinkedinAuthor(input);
  if (!authorRes.ok) return authorRes;

  const commentary = formatPostCaption(input.caption, input.hashtags);
  const firstMedia = input.media[0];
  const args: Record<string, unknown> = {
    author: authorRes.author,
    commentary,
    ...(firstMedia ? { media_url: firstMedia.url } : {}),
  };

  const published = await runValidatedTool({
    composio: input.composio,
    schemaGuard: input.schemaGuard,
    context: input.context,
    tool: "LINKEDIN_CREATE_LINKED_IN_POST",
    args,
  });
  if (!published.ok) {
    return {
      ok: false,
      outcome: published.uncertain ? "uncertain" : "failed",
      error: published.error,
    };
  }

  return {
    ok: true,
    externalPostId: asNonEmptyString(published.data.id) ?? asNonEmptyString(published.data.postId),
    externalUrl: asNonEmptyString(published.data.url) ?? asNonEmptyString(published.data.permalink),
  };
}

/**
 * Publishes a single social post via Composio with Rule-14 input schema validation before
 * every action call and explicit uncertain/failed separation.
 */
export async function publishMarketingPostViaComposio(
  input: PublishPostActionInput,
): Promise<PublishPostActionResult> {
  if (input.platform === "instagram") return publishInstagramPost(input);
  return publishLinkedinPost(input);
}
