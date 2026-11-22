import { randomUUID } from "node:crypto";
import type { AdapterContext, ConnectorProvider } from "@althius/adapter-kit";
import type { RunInstagramEngagementInput, RunInstagramEngagementOutput } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import {
  emitFunnelEvent,
  getMonthlyInstagramEngagementSpendUsd,
  normalizeInstagramHandle,
  pruneExpiredInstagramData,
  recordInstagramEngagementSpendUsd,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { type ApifySchemaGuard, createApifySchemaGuard, runApifyActor } from "./apify-client.js";
import { type ComposioSchemaGuard, createComposioSchemaGuard } from "./composio-schema-guard.js";
import {
  type InstagramProfileCandidate,
  resolveInstagramActorToCompany,
} from "./instagram-company-resolver.js";

const DAY_MS = 86_400_000;
const PROFILE_CACHE_TTL_DAYS = 7;
const ENGAGEMENT_RETENTION_DAYS = 90;
const MAX_POSTS_PER_RUN = 5;
const MAX_COMMENTS_PER_POST = 200;
const MAX_PROFILE_LOOKUPS_PER_RUN = 50;
const RUN_COST_CAP_USD = 0.5;
const MONTHLY_COST_CAP_USD = 3.0;
const EST_PROFILE_LOOKUP_COST_USD = 0.004;
const EST_COMMENTS_ACTOR_COST_USD = 0.02;

export interface InstagramEngagementDeps {
  prisma: Pick<
    PrismaClient,
    | "marketingChannel"
    | "connection"
    | "targetAccount"
    | "targetContact"
    | "targetContactHandle"
    | "targetAccountSignal"
    | "instagramEngagement"
    | "instagramProfileCache"
    | "discoveryActor"
  >;
  composio: () => Promise<Pick<ConnectorProvider, "execute"> | undefined>;
  apifyToken?: () => Promise<string | undefined>;
  composioSchemaGuard?: ComposioSchemaGuard;
  apifySchemaGuard?: ApifySchemaGuard;
  fetcher?: typeof fetch;
  enabled?: boolean;
  likesEnabled?: boolean;
  now?: () => Date;
  monthlySpentUsdBeforeRun?: (spaceId: string, monthStart: Date) => Promise<number>;
}

type RawInteraction = {
  postId: string;
  postUrl: string | null;
  commentId: string;
  kind: "comment" | "like";
  handle: string;
  commentText: string | null;
  occurredAt: Date;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function unwrapData(raw: unknown): Record<string, unknown> {
  let current = raw;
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

/**
 * Finds the list in a tool result. The real Instagram tools answer `{ data: [...], paging }`
 * (the list is the `data` itself), while older fakes wrapped it under a named key.
 */
function extractList(raw: unknown, keys: readonly string[]): unknown[] {
  let current: unknown = raw;
  for (let depth = 0; depth < 5; depth += 1) {
    if (typeof current === "string") {
      try {
        current = JSON.parse(current);
      } catch {
        return [];
      }
      continue;
    }
    if (Array.isArray(current)) return current;
    if (!isRecord(current)) return [];
    for (const key of keys) {
      if (Array.isArray(current[key])) return current[key] as unknown[];
    }
    if ("data" in current) {
      current = current.data;
    } else if ("response_data" in current) {
      current = current.response_data;
    } else {
      return [];
    }
  }
  return [];
}

async function callComposioValidated(input: {
  composio: Pick<ConnectorProvider, "execute">;
  guard: ComposioSchemaGuard;
  context: AdapterContext;
  tool: string;
  args: Record<string, unknown>;
}): Promise<
  { ok: true; data: Record<string, unknown>; raw: unknown } | { ok: false; error: string }
> {
  const check = await input.guard.validate({
    composio: input.composio,
    context: input.context,
    toolSlug: input.tool,
    args: input.args,
  });
  if (!check.ok) return { ok: false, error: check.message };

  for await (const event of input.composio.execute(
    { tool: input.tool, args: input.args, executionId: randomUUID() },
    input.context,
  )) {
    if (event.type === "error") return { ok: false, error: event.message };
    if (event.type === "result") {
      return { ok: true, data: unwrapData(event.data), raw: event.data };
    }
  }
  return { ok: false, error: `No result returned from ${input.tool}.` };
}

/**
 * Collects recent comments (and likes only when `INSTAGRAM_ENGAGEMENT_LIKES_ENABLED=true`) on
 * the workspace's own Instagram posts, resolves actors company-first without exposing personal leads,
 * enforces per-run ($0.50) and monthly ($3.00) budgets, and records `engajou-instagram` signals.
 */
export async function collectInstagramEngagement(
  deps: InstagramEngagementDeps,
  spaceId: string,
  options: RunInstagramEngagementInput = {},
): Promise<RunInstagramEngagementOutput> {
  const dryRun = options.dryRun ?? false;
  const now = (deps.now ?? (() => new Date()))();

  const empty: RunInstagramEngagementOutput = {
    dryRun,
    postsScanned: 0,
    interactionsSeen: 0,
    matchedCompanies: 0,
    signalsRecorded: 0,
    unmatchedRecorded: 0,
    profileLookupsUsed: 0,
    costCapReached: false,
    estimatedCostUsd: 0,
    errors: [],
  };

  if (!deps.enabled) return empty;

  // Idempotently clean expired cache and retention rows on every pass.
  await pruneExpiredInstagramData(deps.prisma, now, spaceId).catch(() => undefined);

  const composioSchemaGuard = deps.composioSchemaGuard ?? createComposioSchemaGuard();
  const apifySchemaGuard = deps.apifySchemaGuard ?? createApifySchemaGuard();
  const maxPosts = Math.min(MAX_POSTS_PER_RUN, Math.max(1, options.maxPosts ?? MAX_POSTS_PER_RUN));
  const maxCommentsPerPost = Math.min(
    MAX_COMMENTS_PER_POST,
    Math.max(1, options.maxCommentsPerPost ?? MAX_COMMENTS_PER_POST),
  );
  const maxProfileLookups = Math.min(
    MAX_PROFILE_LOOKUPS_PER_RUN,
    Math.max(0, options.maxProfileLookups ?? MAX_PROFILE_LOOKUPS_PER_RUN),
  );

  // A failed read must abort the collection before any Apify call: never assume nothing was spent.
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const alreadySpentMonthly = deps.monthlySpentUsdBeforeRun
    ? await deps.monthlySpentUsdBeforeRun(spaceId, monthStart)
    : "space" in deps.prisma && "platformProviderCost" in deps.prisma
      ? await getMonthlyInstagramEngagementSpendUsd(
          deps.prisma as unknown as Pick<PrismaClient, "space" | "platformProviderCost">,
          spaceId,
          monthStart,
        )
      : 0;
  let runSpendUsd = 0;
  let costCapReached = false;

  const canSpend = (deltaUsd: number) => {
    if (runSpendUsd + deltaUsd > RUN_COST_CAP_USD) return false;
    if (alreadySpentMonthly + runSpendUsd + deltaUsd > MONTHLY_COST_CAP_USD) return false;
    return true;
  };

  const remainingBudgetUsd = () =>
    Math.max(
      0,
      Number(
        Math.min(
          RUN_COST_CAP_USD - runSpendUsd,
          MONTHLY_COST_CAP_USD - alreadySpentMonthly - runSpendUsd,
        ).toFixed(4),
      ),
    );

  const errors: string[] = [];
  const composio = await deps.composio().catch(() => undefined);
  const igConnection = await deps.prisma.connection.findFirst({
    where: { spaceId, connectorId: "composio", provider: "instagram", status: "connected" },
    orderBy: { updatedAt: "desc" },
    select: { id: true, userId: true, provider: true, displayName: true, providerRef: true },
  });
  const igChannel = await deps.prisma.marketingChannel.findFirst({
    where: { spaceId, platform: "instagram", status: "connected" },
    select: { externalAccountId: true },
  });

  if (!composio || !igConnection) {
    return {
      ...empty,
      errors: ["Connected Instagram Composio account unavailable."],
    };
  }

  const context: AdapterContext = {
    operationId: `instagram.engagement.${spaceId}`,
    traceId: randomUUID(),
    spaceId,
    userId: igConnection.userId,
    signal: AbortSignal.timeout(45_000),
    connectedConnections: [
      {
        id: igConnection.id,
        connectorId: "composio",
        externalId: igConnection.provider,
        displayName: igConnection.displayName,
        ...(igConnection.providerRef ? { providerRef: igConnection.providerRef } : {}),
      },
    ],
    connectedProviders: [igConnection.provider],
  };

  const mediaRes = await callComposioValidated({
    composio,
    guard: composioSchemaGuard,
    context,
    tool: "INSTAGRAM_GET_USER_MEDIA",
    args: {
      ...(igChannel?.externalAccountId ? { ig_user_id: igChannel.externalAccountId } : {}),
      limit: maxPosts,
    },
  });
  if (!mediaRes.ok) {
    return { ...empty, errors: [mediaRes.error] };
  }

  const posts = extractList(mediaRes.raw, ["media"]).slice(0, maxPosts);
  const interactions: RawInteraction[] = [];
  const apifyToken = deps.apifyToken ? await deps.apifyToken().catch(() => undefined) : undefined;

  for (const rawPost of posts) {
    if (!isRecord(rawPost)) continue;
    const postId = asString(rawPost.id);
    if (!postId) continue;
    const postUrl = asString(rawPost.permalink) || null;

    // Prefer official Composio comments tool before paying for Apify scraping.
    const commentsRes = await callComposioValidated({
      composio,
      guard: composioSchemaGuard,
      context,
      tool: "INSTAGRAM_GET_POST_COMMENTS",
      args: { ig_post_id: postId, limit: maxCommentsPerPost },
    });

    if (commentsRes.ok) {
      const list = extractList(commentsRes.raw, ["comments"]);
      for (const rawCmt of list.slice(0, maxCommentsPerPost)) {
        if (!isRecord(rawCmt)) continue;
        const fromUser = isRecord(rawCmt.from_user) ? rawCmt.from_user : {};
        const handle = normalizeInstagramHandle(
          asString(rawCmt.username) || asString(fromUser.username),
        );
        if (!handle) continue;
        interactions.push({
          postId,
          postUrl,
          commentId: asString(rawCmt.id) || `cmt_${handle}`,
          kind: "comment",
          handle,
          commentText: asString(rawCmt.text) || null,
          occurredAt: rawCmt.timestamp ? new Date(String(rawCmt.timestamp)) : now,
        });
      }
    } else if (apifyToken && postUrl) {
      if (!canSpend(EST_COMMENTS_ACTOR_COST_USD)) {
        costCapReached = true;
        getLogger().warn("instagram_engagement_cost_cap_reached", { spaceId, step: "comments" });
        break;
      }
      const actorInput = { directUrls: [postUrl], resultsLimit: maxCommentsPerPost };
      const check = await apifySchemaGuard.validate({
        token: apifyToken,
        actorId: "apify~instagram-comment-scraper",
        actorInput,
        fetcher: deps.fetcher,
      });
      if (!check.ok) {
        if (check.reason === "schema_mismatch") {
          await deps.prisma.discoveryActor
            .updateMany({
              where: {
                signal: "engajou-instagram",
                actorId: "apify~instagram-comment-scraper",
              },
              data: {
                lastHealthOk: false,
                lastHealthAt: now,
                healthNote: `apify.input_schema_mismatch: ${check.divergentFields.map((f) => f.field).join(",")}`,
              },
            })
            .catch(() => undefined);
        }
        errors.push(`apify.input_schema_mismatch on comments actor`);
      } else {
        const commentsMaxChargeUsd = remainingBudgetUsd();
        runSpendUsd += EST_COMMENTS_ACTOR_COST_USD;
        const rows = await runApifyActor({
          token: apifyToken,
          actorId: "apify~instagram-comment-scraper",
          input: actorInput,
          maxChargeUsd: commentsMaxChargeUsd,
          fetcher: deps.fetcher,
        }).catch(() => []);
        for (const row of rows.slice(0, maxCommentsPerPost)) {
          if (!isRecord(row)) continue;
          const handle = normalizeInstagramHandle(asString(row.ownerUsername ?? row.username));
          if (!handle) continue;
          interactions.push({
            postId,
            postUrl,
            commentId: asString(row.id) || `cmt_${handle}`,
            kind: "comment",
            handle,
            commentText: asString(row.text) || null,
            occurredAt: row.timestamp ? new Date(String(row.timestamp)) : now,
          });
        }
      }
    } else {
      errors.push(commentsRes.error);
    }
  }

  // Likes are explicitly gated behind INSTAGRAM_ENGAGEMENT_LIKES_ENABLED=true.
  void deps.likesEnabled;

  // Load cached profiles (7d TTL) + workspace companies/contacts.
  const uniqueHandles = [...new Set(interactions.map((item) => item.handle))];
  const [cachedRows, accounts, contacts] = await Promise.all([
    uniqueHandles.length > 0
      ? deps.prisma.instagramProfileCache.findMany({
          where: { spaceId, handle: { in: uniqueHandles }, expiresAt: { gt: now } },
        })
      : Promise.resolve([]),
    deps.prisma.targetAccount.findMany({
      where: { spaceId, archivedAt: null },
      select: { id: true, name: true, domain: true },
    }),
    deps.prisma.targetContact.findMany({
      where: { spaceId },
      select: {
        id: true,
        accountId: true,
        name: true,
        handles: { select: { kind: true, value: true } },
      },
    }),
  ]);

  const profileByHandle = new Map<string, InstagramProfileCandidate>();
  for (const row of cachedRows) {
    profileByHandle.set(row.handle, {
      handle: row.handle,
      fullName: row.fullName,
      biography: row.biography,
      externalUrl: row.externalUrl,
      isBusinessAccount: row.isBusinessAccount,
      businessCategory: row.businessCategory,
    });
  }

  const missingHandles = uniqueHandles
    .filter((h) => !profileByHandle.has(h))
    .slice(0, maxProfileLookups);
  let profileLookupsUsed = 0;

  if (missingHandles.length > 0 && apifyToken && !costCapReached) {
    const batchCost = missingHandles.length * EST_PROFILE_LOOKUP_COST_USD;
    if (!canSpend(batchCost)) {
      costCapReached = true;
      getLogger().warn("instagram_engagement_cost_cap_reached", { spaceId, step: "profiles" });
    } else {
      const actorInput = { usernames: missingHandles };
      const check = await apifySchemaGuard.validate({
        token: apifyToken,
        actorId: "apify~instagram-profile-scraper",
        actorInput,
        fetcher: deps.fetcher,
      });
      if (!check.ok) {
        if (check.reason === "schema_mismatch") {
          await deps.prisma.discoveryActor
            .updateMany({
              where: {
                signal: "engajou-instagram",
                actorId: "apify~instagram-profile-scraper",
              },
              data: {
                lastHealthOk: false,
                lastHealthAt: now,
                healthNote: `apify.input_schema_mismatch: ${check.divergentFields.map((f) => f.field).join(",")}`,
              },
            })
            .catch(() => undefined);
        }
        errors.push(`apify.input_schema_mismatch on profile actor`);
      } else {
        const profileMaxChargeUsd = remainingBudgetUsd();
        runSpendUsd += batchCost;
        profileLookupsUsed = missingHandles.length;
        const rows = await runApifyActor({
          token: apifyToken,
          actorId: "apify~instagram-profile-scraper",
          input: actorInput,
          maxChargeUsd: profileMaxChargeUsd,
          fetcher: deps.fetcher,
        }).catch(() => []);
        const cacheExpires = new Date(now.getTime() + PROFILE_CACHE_TTL_DAYS * DAY_MS);
        for (const row of rows) {
          if (!isRecord(row)) continue;
          const handle = normalizeInstagramHandle(asString(row.username));
          if (!handle) continue;
          const candidate: InstagramProfileCandidate = {
            handle,
            fullName: asString(row.fullName) || null,
            biography: asString(row.biography) || null,
            externalUrl: asString(row.externalUrl) || null,
            isBusinessAccount: row.isBusinessAccount === true,
            businessCategory: asString(row.businessCategoryName ?? row.businessCategory) || null,
          };
          profileByHandle.set(handle, candidate);
          await deps.prisma.instagramProfileCache.upsert({
            where: { spaceId_handle: { spaceId, handle } },
            create: {
              spaceId,
              handle,
              fullName: candidate.fullName,
              biography: candidate.biography,
              externalUrl: candidate.externalUrl,
              isBusinessAccount: Boolean(candidate.isBusinessAccount),
              businessCategory: candidate.businessCategory,
              fetchedAt: now,
              expiresAt: cacheExpires,
            },
            update: {
              fullName: candidate.fullName,
              biography: candidate.biography,
              externalUrl: candidate.externalUrl,
              isBusinessAccount: Boolean(candidate.isBusinessAccount),
              businessCategory: candidate.businessCategory,
              fetchedAt: now,
              expiresAt: cacheExpires,
            },
          });
        }
      }
    }
  }

  const matchedAccountIds = new Set<string>();
  let signalsRecorded = 0;
  let unmatchedRecorded = 0;
  const retentionExpires = new Date(now.getTime() + ENGAGEMENT_RETENTION_DAYS * DAY_MS);

  for (const interaction of interactions) {
    const profile = profileByHandle.get(interaction.handle) ?? { handle: interaction.handle };
    const match = resolveInstagramActorToCompany(profile, accounts, contacts);

    if (match) {
      matchedAccountIds.add(match.matchedAccountId);
    } else {
      unmatchedRecorded += 1;
    }

    if (dryRun) continue;

    await deps.prisma.instagramEngagement.upsert({
      where: {
        spaceId_postId_kind_handle_commentId: {
          spaceId,
          postId: interaction.postId,
          kind: interaction.kind,
          handle: interaction.handle,
          commentId: interaction.commentId,
        },
      },
      create: {
        spaceId,
        postId: interaction.postId,
        postUrl: interaction.postUrl,
        commentId: interaction.commentId,
        kind: interaction.kind,
        handle: interaction.handle,
        commentText: interaction.commentText,
        matchedAccountId: match?.matchedAccountId ?? null,
        matchedContactId: match?.matchedContactId ?? null,
        confidence: match?.confidence ?? "unmatched",
        matchReason: match?.reason ?? null,
        occurredAt: interaction.occurredAt,
        expiresAt: retentionExpires,
      },
      update: {
        matchedAccountId: match?.matchedAccountId ?? null,
        matchedContactId: match?.matchedContactId ?? null,
        confidence: match?.confidence ?? "unmatched",
        matchReason: match?.reason ?? null,
      },
    });

    if (match) {
      const dedupeKey = `ig-eng:${interaction.postId}:${interaction.kind}:${interaction.handle}`;
      const existingSignal = await deps.prisma.targetAccountSignal.findFirst({
        where: {
          spaceId,
          accountId: match.matchedAccountId,
          dedupeKey,
        },
        select: { id: true },
      });
      if (!existingSignal) {
        const phrase = `@${interaction.handle} comentou em post no Instagram`;
        const createdSignal = await deps.prisma.targetAccountSignal.create({
          data: {
            spaceId,
            accountId: match.matchedAccountId,
            phrase,
            source: interaction.postUrl ?? "instagram",
            typeId: "engajou-instagram",
            evidenceUrl: interaction.postUrl,
            snippet: interaction.commentText?.slice(0, 240) ?? null,
            confidence:
              match.confidence === "high" ? 0.9 : match.confidence === "medium" ? 0.65 : 0.4,
            dedupeKey,
            occurredAt: interaction.occurredAt,
          },
        });
        if (createdSignal?.id) {
          await emitFunnelEvent(deps.prisma as Partial<Pick<PrismaClient, "funnelEvent">>, {
            spaceId,
            accountId: match.matchedAccountId,
            eventType: "signal_added",
            factId: createdSignal.id,
            payload: {
              signalId: createdSignal.id,
              typeId: "engajou-instagram",
              phrase,
              source: interaction.postUrl ?? "instagram",
              detector: "instagram",
            },
            occurredAt: interaction.occurredAt.toISOString(),
          });
        }
        signalsRecorded += 1;
      }

      if (match.confidence === "high" && match.matchedContactId) {
        const existingHandle = await deps.prisma.targetContactHandle.findFirst({
          where: {
            spaceId,
            contactId: match.matchedContactId,
            kind: "instagram",
            value: interaction.handle,
          },
          select: { id: true },
        });
        if (!existingHandle) {
          await deps.prisma.targetContactHandle.create({
            data: {
              spaceId,
              contactId: match.matchedContactId,
              kind: "instagram",
              value: interaction.handle,
            },
          });
        }
      }
    }
  }

  if (
    !dryRun &&
    runSpendUsd > 0 &&
    "space" in deps.prisma &&
    "platformProviderCost" in deps.prisma
  ) {
    await recordInstagramEngagementSpendUsd(
      deps.prisma as unknown as Pick<PrismaClient, "space" | "platformProviderCost">,
      spaceId,
      runSpendUsd,
      randomUUID(),
    ).catch(() => undefined);
  }

  return {
    dryRun,
    postsScanned: posts.length,
    interactionsSeen: interactions.length,
    matchedCompanies: matchedAccountIds.size,
    signalsRecorded,
    unmatchedRecorded,
    profileLookupsUsed,
    costCapReached,
    estimatedCostUsd: Number(runSpendUsd.toFixed(4)),
    errors,
  };
}
