import type { AdapterContext, ArtifactStore } from "@althius/adapter-kit";
import type { PublishedPageSummary } from "@althius/contracts";
import { LIVE_MIN_MS, publishedPagePublicUrl } from "@althius/core";
import {
  generatePublishedSlug,
  serializePublishedBundle,
  validatePublishedBundle,
} from "@althius/core/node/published-pages";
import type { PrismaClient } from "@althius/db";

export interface PublishedPageEntryInput {
  path: string;
  bytes: Uint8Array;
}

export class PublishedPageRateLimitError extends Error {
  constructor(waitMs: number) {
    super(`Wait ${Math.ceil(waitMs / 1000)}s before publishing another update`);
    this.name = "PublishedPageRateLimitError";
  }
}

export class PublishedPageNotFoundError extends Error {
  constructor() {
    super("Published page not found");
    this.name = "PublishedPageNotFoundError";
  }
}

function toSummary(
  row: {
    id: string;
    spaceId: string;
    botId: string;
    slug: string;
    title: string;
    access: string;
    status: string;
    fileCount: number;
    totalBytes: number;
    contentHash: string;
    publishedAt: Date;
    unpublishedAt: Date | null;
    bot?: { name: string } | null;
  },
  urls: { apiUrl: string; publishedAppsOrigin?: string },
): PublishedPageSummary {
  return {
    id: row.id,
    spaceId: row.spaceId,
    botId: row.botId,
    ...(row.bot?.name ? { botName: row.bot.name } : {}),
    slug: row.slug,
    title: row.title,
    url: publishedPagePublicUrl({
      slug: row.slug,
      apiUrl: urls.apiUrl,
      publishedAppsOrigin: urls.publishedAppsOrigin,
    }),
    access: row.access === "link" ? "link" : "link",
    status: row.status === "unpublished" || row.status === "taken_down" ? row.status : "live",
    fileCount: row.fileCount,
    totalBytes: row.totalBytes,
    contentHash: row.contentHash,
    publishedAt: row.publishedAt.toISOString(),
    unpublishedAt: row.unpublishedAt ? row.unpublishedAt.toISOString() : null,
  };
}

export async function publishPageFromEntries(
  deps: {
    prisma: PrismaClient;
    artifacts: ArtifactStore;
    secrets: readonly string[];
    apiUrl: string;
    publishedAppsOrigin?: string;
    now?: () => Date;
  },
  input: {
    spaceId: string;
    botId: string;
    createdById?: string;
    title: string;
    entries: readonly PublishedPageEntryInput[];
    artifactId?: string;
    adapterContext: AdapterContext;
  },
): Promise<{ page: PublishedPageSummary; reused: boolean }> {
  const now = (deps.now ?? (() => new Date()))();
  const title = input.title.trim().slice(0, 160) || "Published page";
  const bundle = validatePublishedBundle(input.entries, deps.secrets);

  const existingSame = await deps.prisma.publishedPage.findFirst({
    where: {
      spaceId: input.spaceId,
      botId: input.botId,
      contentHash: bundle.contentHash,
      status: "live",
    },
    orderBy: { publishedAt: "desc" },
  });
  if (existingSame) {
    return {
      page: toSummary(existingSame, {
        apiUrl: deps.apiUrl,
        publishedAppsOrigin: deps.publishedAppsOrigin,
      }),
      reused: true,
    };
  }

  const recent = await deps.prisma.publishedPage.findFirst({
    where: {
      spaceId: input.spaceId,
      botId: input.botId,
    },
    orderBy: { publishedAt: "desc" },
    select: { publishedAt: true },
  });
  if (recent) {
    const elapsedMs = now.getTime() - recent.publishedAt.getTime();
    if (elapsedMs >= 0 && elapsedMs < LIVE_MIN_MS) {
      throw new PublishedPageRateLimitError(LIVE_MIN_MS - elapsedMs);
    }
  }

  const serialized = serializePublishedBundle(bundle);
  const stored = await deps.artifacts.put(
    {
      name: "published-bundle.json",
      mimeType: "application/json",
      bytes: serialized,
    },
    input.adapterContext,
  );
  const slug = generatePublishedSlug();
  try {
    const row = await deps.prisma.publishedPage.create({
      data: {
        spaceId: input.spaceId,
        botId: input.botId,
        artifactId: input.artifactId ?? null,
        storageKey: stored.id,
        slug,
        title,
        contentHash: bundle.contentHash,
        access: "link",
        status: "live",
        fileCount: bundle.fileCount,
        totalBytes: bundle.totalBytes,
        publishedAt: now,
        createdById: input.createdById ?? null,
      },
    });
    return {
      page: toSummary(row, {
        apiUrl: deps.apiUrl,
        publishedAppsOrigin: deps.publishedAppsOrigin,
      }),
      reused: false,
    };
  } catch (error) {
    await deps.artifacts.remove(stored.id, input.adapterContext).catch(() => undefined);
    throw error;
  }
}

export async function unpublishPageBySlugOrId(
  deps: {
    prisma: PrismaClient;
    apiUrl: string;
    publishedAppsOrigin?: string;
    now?: () => Date;
  },
  input: {
    spaceId: string;
    idOrSlug: string;
  },
): Promise<PublishedPageSummary> {
  const row = await deps.prisma.publishedPage.findFirst({
    where: {
      spaceId: input.spaceId,
      OR: [{ id: input.idOrSlug }, { slug: input.idOrSlug }],
    },
    include: { bot: { select: { name: true } } },
  });
  if (!row) throw new PublishedPageNotFoundError();
  if (row.status === "live") {
    const now = (deps.now ?? (() => new Date()))();
    const updated = await deps.prisma.publishedPage.update({
      where: { id: row.id },
      data: { status: "unpublished", unpublishedAt: now },
      include: { bot: { select: { name: true } } },
    });
    return toSummary(updated, {
      apiUrl: deps.apiUrl,
      publishedAppsOrigin: deps.publishedAppsOrigin,
    });
  }
  return toSummary(row, {
    apiUrl: deps.apiUrl,
    publishedAppsOrigin: deps.publishedAppsOrigin,
  });
}

export async function listPublishedPagesForSpace(
  deps: {
    prisma: PrismaClient;
    apiUrl: string;
    publishedAppsOrigin?: string;
  },
  input: { spaceId: string; botId?: string },
): Promise<PublishedPageSummary[]> {
  const rows = await deps.prisma.publishedPage.findMany({
    where: {
      spaceId: input.spaceId,
      ...(input.botId ? { botId: input.botId } : {}),
    },
    include: { bot: { select: { name: true } } },
    orderBy: [{ status: "asc" }, { publishedAt: "desc" }],
    take: 100,
  });
  return rows.map((row) =>
    toSummary(row, {
      apiUrl: deps.apiUrl,
      publishedAppsOrigin: deps.publishedAppsOrigin,
    }),
  );
}
