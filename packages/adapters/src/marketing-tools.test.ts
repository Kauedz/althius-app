import { computeContentPostHash } from "@althius/db";
import { describe, expect, it } from "vitest";
import { builtinAgentTools } from "./builtin-tools.js";
import {
  adsOverviewTool,
  contentCalendarListTool,
  contentPostProposeTool,
  contentPostUpdateTool,
} from "./marketing-tools.js";
import { READ_ONLY_AGENT_TOOLS, selectBuiltinToolsForRun } from "./run-tool-selection.js";
import { taskTools } from "./run-tools-tasks.js";

type StoredAssetRow = {
  id: string;
  spaceId: string;
  postId: string;
  artifactId: string | null;
  url: string | null;
  mimeType: string;
  order: number;
  width: number | null;
  height: number | null;
};

type StoredPostRow = {
  id: string;
  spaceId: string;
  channelId: string | null;
  platform: string;
  format: string;
  title: string | null;
  caption: string;
  hashtags: string[];
  status: string;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  externalPostId: string | null;
  externalUrl: string | null;
  approvedByUserId: string | null;
  approvedAt: Date | null;
  approvedHash: string | null;
  proposedByBotId: string | null;
  createdByUserId: string | null;
  lastError: string | null;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
  assets: StoredAssetRow[];
};

function createInMemoryContentPrisma() {
  const posts = new Map<string, StoredPostRow>();
  const channels = new Map<string, Record<string, unknown>>([
    [
      "ch-ig",
      {
        id: "ch-ig",
        spaceId: "space-1",
        platform: "instagram",
        accountLabel: "@althius",
        externalAccountId: "ig_1",
        connectionId: "conn-1",
        status: "connected",
        dailyLimit: 5,
        lastError: null,
        lastVerifiedAt: null,
        createdAt: new Date("2027-01-01T00:00:00Z"),
        updatedAt: new Date("2027-01-01T00:00:00Z"),
      },
    ],
  ]);

  let seq = 0;

  const core = {
    marketingChannel: {
      findMany: async ({ where }: { where: { spaceId: string } }) =>
        [...channels.values()].filter((c) => c.spaceId === where.spaceId),
      findFirst: async ({ where }: { where: { id?: string; spaceId: string } }) =>
        [...channels.values()].find(
          (c) => c.spaceId === where.spaceId && (!where.id || c.id === where.id),
        ) ?? null,
    },
    contentAsset: {
      deleteMany: async ({ where }: { where: { postId: string } }) => {
        const post = posts.get(where.postId);
        if (post) post.assets = [];
        return { count: 0 };
      },
      createMany: async ({
        data,
      }: {
        data: Array<{
          spaceId: string;
          postId: string;
          artifactId: string | null;
          url: string | null;
          mimeType: string;
          order: number;
          width: number | null;
          height: number | null;
        }>;
      }) => {
        for (const [idx, item] of data.entries()) {
          const post = posts.get(item.postId);
          if (post) post.assets.push({ id: `asset_c_${idx}`, ...item });
        }
        return { count: data.length };
      },
    },
    contentPost: {
      findMany: async ({ where }: { where: { spaceId: string; platform?: string } }) =>
        [...posts.values()]
          .filter(
            (p) =>
              p.spaceId === where.spaceId && (!where.platform || p.platform === where.platform),
          )
          .map((p) => ({ ...p, assets: [...p.assets] })),
      findFirst: async ({ where }: { where: { id: string; spaceId: string } }) => {
        const found = posts.get(where.id);
        if (!found || found.spaceId !== where.spaceId) return null;
        return { ...found, assets: [...found.assets] };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = `post_${++seq}`;
        const now = new Date("2027-01-05T10:00:00Z");
        const rawAssets = ((data.assets as { create?: Array<Record<string, unknown>> })?.create ??
          []) as Array<Record<string, unknown>>;
        const row: StoredPostRow = {
          id,
          spaceId: String(data.spaceId),
          channelId: (data.channelId as string | null | undefined) ?? null,
          platform: String(data.platform),
          format: String(data.format ?? "post"),
          title: (data.title as string | null | undefined) ?? null,
          caption: String(data.caption ?? ""),
          hashtags: (data.hashtags as string[] | undefined) ?? [],
          status: String(data.status ?? "draft"),
          scheduledAt: (data.scheduledAt as Date | null | undefined) ?? null,
          publishedAt: null,
          externalPostId: null,
          externalUrl: null,
          approvedByUserId: null,
          approvedAt: null,
          approvedHash: null,
          proposedByBotId: (data.proposedByBotId as string | null | undefined) ?? null,
          createdByUserId: (data.createdByUserId as string | null | undefined) ?? null,
          lastError: null,
          attempts: 0,
          createdAt: now,
          updatedAt: now,
          assets: rawAssets.map((a, idx) => ({
            id: `asset_${idx}`,
            spaceId: String(a.spaceId ?? data.spaceId),
            postId: id,
            artifactId: (a.artifactId as string | null | undefined) ?? null,
            url: (a.url as string | null | undefined) ?? null,
            mimeType: String(a.mimeType ?? "image/jpeg"),
            order: Number(a.order ?? idx),
            width: null,
            height: null,
          })),
        };
        posts.set(id, row);
        return { ...row, assets: [...row.assets] };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const existing = posts.get(where.id);
        if (!existing) throw new Error("Not found");
        const updated: StoredPostRow = {
          ...existing,
          ...(data as Partial<StoredPostRow>),
          updatedAt: new Date("2027-01-05T11:00:00Z"),
          assets: [...existing.assets],
        };
        posts.set(where.id, updated);
        return { ...updated, assets: [...updated.assets] };
      },
    },
  };

  const prismaMock = {
    ...core,
    $transaction: async <T>(fn: (tx: typeof core) => Promise<T>): Promise<T> => fn(core),
  };

  return {
    posts,
    prisma: prismaMock as never,
  };
}

describe("marketing bot tools & gating", () => {
  it("registers tools and gates them by marketingPostsEnabled and guest isolation", () => {
    const names = ["content_calendar_list", "content_post_propose", "content_post_update"] as const;
    for (const name of names) {
      expect(builtinAgentTools.some((t) => t.name === name)).toBe(true);
      expect(typeof taskTools[name]).toBe("function");
    }
    expect(READ_ONLY_AGENT_TOOLS.has("content_calendar_list")).toBe(true);
    expect(READ_ONLY_AGENT_TOOLS.has("content_post_propose")).toBe(false);

    const baseOpts = {
      graphicalToolsAllowed: false,
      groupId: null,
      trigger: "user",
      semanticMemoryEnabled: false,
      messagingChannelRun: false,
    };

    const disabledNames = selectBuiltinToolsForRun({
      ...baseOpts,
      marketingPostsEnabled: false,
    }).map((t) => t.name);
    for (const name of names) expect(disabledNames).not.toContain(name);

    const enabledNames = selectBuiltinToolsForRun({
      ...baseOpts,
      marketingPostsEnabled: true,
    }).map((t) => t.name);
    for (const name of names) expect(enabledNames).toContain(name);

    const guestNames = selectBuiltinToolsForRun({
      ...baseOpts,
      marketingPostsEnabled: true,
      marketingAdsDashboardEnabled: true,
      guestRun: true,
    }).map((t) => t.name);
    for (const name of [...names, "ads_overview", "ads_sync_now"]) {
      expect(guestNames).not.toContain(name);
    }

    const adsOff = selectBuiltinToolsForRun({
      ...baseOpts,
      marketingAdsDashboardEnabled: false,
    }).map((t) => t.name);
    expect(adsOff).not.toContain("ads_overview");
    expect(adsOff).not.toContain("ads_sync_now");

    const adsOn = selectBuiltinToolsForRun({
      ...baseOpts,
      marketingAdsDashboardEnabled: true,
    }).map((t) => t.name);
    expect(adsOn).toContain("ads_overview");
    expect(adsOn).toContain("ads_sync_now");
    expect(READ_ONLY_AGENT_TOOLS.has("ads_overview")).toBe(true);
    expect(READ_ONLY_AGENT_TOOLS.has("ads_sync_now")).toBe(false);
  });

  it("refuses adsOverviewTool when MARKETING_ADS_DASHBOARD_ENABLED is off", async () => {
    const db = createInMemoryContentPrisma();
    const res = await adsOverviewTool(
      { prisma: db.prisma, marketingAdsDashboardEnabled: false },
      "space-1",
      {},
    );
    expect(res).toEqual({ error: "Ads dashboard is disabled." });
  });

  it("proposes posts strictly as proposed with no auto-approval and resets approved posts on bot update", async () => {
    const db = createInMemoryContentPrisma();

    const off = await contentPostProposeTool(
      { prisma: db.prisma, marketingPostsEnabled: false },
      { spaceId: "space-1", botId: "bot-1", userId: "user-1" },
      { platform: "instagram", caption: "Oi" },
    );
    expect("error" in off).toBe(true);

    const proposed = await contentPostProposeTool(
      { prisma: db.prisma, marketingPostsEnabled: true },
      { spaceId: "space-1", botId: "bot-1", userId: "user-1" },
      {
        platform: "instagram",
        format: "carousel",
        caption: "Checklist de outbound B2B",
        hashtags: ["b2b", "#vendas"],
        assets: ["attachments/art_12345678.jpg"],
      },
    );
    if (!("post" in proposed) || !proposed.post) throw new Error("expected post");
    expect(proposed.post.status).toBe("proposed");
    expect(proposed.post.approvedHash).toBeNull();
    expect(proposed.post.assets[0]?.artifactId).toBe("art_12345678");

    const cal = await contentCalendarListTool(
      { prisma: db.prisma, marketingPostsEnabled: true },
      "space-1",
      {},
    );
    expect("posts" in cal && cal.posts).toHaveLength(1);

    // Simulate human scheduling + approving that post, then bot editing it.
    const stored = db.posts.get(proposed.post.id)!;
    stored.status = "scheduled";
    stored.approvedByUserId = "user-1";
    stored.approvedAt = new Date("2027-01-05T10:30:00Z");
    stored.approvedHash = computeContentPostHash({
      channelId: "ch-ig",
      platform: "instagram",
      format: "carousel",
      title: null,
      caption: "Checklist de outbound B2B",
      hashtags: ["#b2b", "#vendas"],
      assets: [{ artifactId: "art_12345678", url: null, mimeType: "image/jpeg", order: 0 }],
    });

    const updated = await contentPostUpdateTool(
      { prisma: db.prisma, marketingPostsEnabled: true },
      "space-1",
      { id: proposed.post.id, caption: "Legenda alterada pelo bot" },
    );
    if (!("post" in updated) || !updated.post) throw new Error("expected updated post");
    expect(updated.post.status).toBe("proposed");
    expect(updated.post.approvedHash).toBeNull();
    expect(updated.reapprovalRequired).toBe(true);
  });
});
