import { computeContentPostHash } from "@althius/db";
import { describe, expect, it } from "vitest";
import { ComposioConnector } from "./composio-connector.js";
import { FakeComposioClient } from "./composio-fake.js";
import { createComposioSchemaGuard } from "./composio-schema-guard.js";
import { publishDuePosts } from "./marketing-dispatcher.js";

type StoredChannel = {
  id: string;
  spaceId: string;
  platform: string;
  accountLabel: string;
  externalAccountId: string | null;
  connectionId: string | null;
  status: string;
  dailyLimit: number;
};

type StoredAsset = {
  id: string;
  postId: string;
  artifactId: string | null;
  url: string | null;
  mimeType: string;
  order: number;
  width: number | null;
  height: number | null;
};

type StoredPost = {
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
  attempts: number;
  leaseUntil: Date | null;
  lastError: string | null;
  updatedAt: Date;
  assets: StoredAsset[];
};

function createFakeMarketingPrisma(seed: {
  channels?: StoredChannel[];
  posts?: StoredPost[];
  connections?: Array<{
    id: string;
    spaceId: string;
    userId: string;
    connectorId: string;
    provider: string;
    status: string;
    displayName: string;
    providerRef: string | null;
    updatedAt: Date;
  }>;
}) {
  const channels = new Map((seed.channels ?? []).map((c) => [c.id, { ...c }]));
  const posts = new Map((seed.posts ?? []).map((p) => [p.id, { ...p, assets: [...p.assets] }]));
  const connections = [...(seed.connections ?? [])];

  return {
    posts,
    prisma: {
      contentPost: {
        updateMany: async ({
          where,
          data,
        }: {
          where: { status?: string; scheduledAt?: { lt?: Date } };
          data: Partial<StoredPost>;
        }) => {
          let count = 0;
          for (const post of posts.values()) {
            const statusOk = !where.status || post.status === where.status;
            const ltOk =
              !where.scheduledAt?.lt ||
              (post.scheduledAt !== null &&
                post.scheduledAt.getTime() < where.scheduledAt.lt.getTime());
            if (statusOk && ltOk && post.leaseUntil === null) {
              Object.assign(post, data);
              count += 1;
            }
          }
          return { count };
        },
        findUnique: async ({ where }: { where: { id: string } }) => {
          const post = posts.get(where.id);
          if (!post) return null;
          return {
            ...post,
            channel: post.channelId ? (channels.get(post.channelId) ?? null) : null,
            assets: [...post.assets],
          };
        },
        count: async ({
          where,
        }: {
          where: { spaceId: string; channelId: string; status: { in: string[] } };
        }) => {
          let total = 0;
          for (const post of posts.values()) {
            if (
              post.spaceId === where.spaceId &&
              post.channelId === where.channelId &&
              where.status.in.includes(post.status)
            ) {
              total += 1;
            }
          }
          return total;
        },
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Record<string, unknown>;
        }) => {
          const post = posts.get(where.id);
          if (!post) throw new Error("not found");
          for (const [key, val] of Object.entries(data)) {
            if (
              key === "attempts" &&
              typeof val === "object" &&
              val !== null &&
              "increment" in val
            ) {
              post.attempts += Number((val as { increment: number }).increment);
            } else {
              (post as Record<string, unknown>)[key] = val;
            }
          }
          return post;
        },
      },
      connection: {
        findFirst: async ({
          where,
        }: {
          where: {
            spaceId: string;
            connectorId: string;
            provider: string;
            status: string;
            id?: string;
          };
        }) => {
          return (
            connections.find(
              (c) =>
                c.spaceId === where.spaceId &&
                c.connectorId === where.connectorId &&
                c.provider === where.provider &&
                c.status === where.status &&
                (!where.id || c.id === where.id),
            ) ?? null
          );
        },
      },
      $queryRaw: async (
        _strings: TemplateStringsArray,
        now: Date,
        missedCutoff: Date,
        batchSize: number,
        leaseUntil: Date,
      ) => {
        const claimed: Array<{ id: string }> = [];
        for (const post of posts.values()) {
          if (claimed.length >= batchSize) break;
          if (
            post.status === "scheduled" &&
            post.scheduledAt &&
            post.scheduledAt.getTime() <= now.getTime() &&
            post.scheduledAt.getTime() >= missedCutoff.getTime() &&
            post.approvedAt !== null &&
            post.approvedHash !== null &&
            (post.leaseUntil === null || post.leaseUntil.getTime() < now.getTime())
          ) {
            post.leaseUntil = leaseUntil;
            claimed.push({ id: post.id });
          }
        }
        return claimed;
      },
    } as never,
  };
}

function makeApprovedPost(overrides: Partial<StoredPost> = {}): StoredPost {
  const base: StoredPost = {
    id: "post-1",
    spaceId: "space-1",
    channelId: "ch-ig",
    platform: "instagram",
    format: "post",
    title: "Post teste",
    caption: "Lançamento Althius",
    hashtags: ["#althius"],
    status: "scheduled",
    scheduledAt: new Date("2027-01-10T12:00:00.000Z"),
    publishedAt: null,
    externalPostId: null,
    externalUrl: null,
    approvedByUserId: "user-1",
    approvedAt: new Date("2027-01-10T10:00:00.000Z"),
    approvedHash: null,
    attempts: 0,
    leaseUntil: null,
    lastError: null,
    updatedAt: new Date("2027-01-10T10:00:00.000Z"),
    assets: [
      {
        id: "asset-1",
        postId: "post-1",
        artifactId: "art_12345678",
        url: null,
        mimeType: "image/png",
        order: 0,
        width: 1080,
        height: 1080,
      },
    ],
    ...overrides,
  };

  if (base.approvedHash === null && !("approvedHash" in overrides)) {
    base.approvedHash = computeContentPostHash({
      channelId: base.channelId,
      platform: base.platform as "instagram" | "linkedin",
      format: base.format as "post" | "carousel" | "reel",
      title: base.title,
      caption: base.caption,
      hashtags: base.hashtags,
      assets: base.assets.map((a) => ({
        artifactId: a.artifactId,
        url: a.url,
        mimeType: a.mimeType,
        order: a.order,
        width: a.width,
        height: a.height,
      })),
    });
  }
  return base;
}

const DEFAULT_CHANNEL: StoredChannel = {
  id: "ch-ig",
  spaceId: "space-1",
  platform: "instagram",
  accountLabel: "@althius",
  externalAccountId: "ig_user_1",
  connectionId: "conn-ig",
  status: "connected",
  dailyLimit: 5,
};

const DEFAULT_CONN = {
  id: "conn-ig",
  spaceId: "space-1",
  userId: "user-1",
  connectorId: "composio",
  provider: "instagram",
  status: "connected",
  displayName: "Instagram",
  providerRef: null,
  updatedAt: new Date("2027-01-01T00:00:00.000Z"),
};

describe("publishDuePosts", () => {
  it("never publishes when MARKETING_POST_PUBLISHING_ENABLED is off", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "instagram");
    const db = createFakeMarketingPrisma({
      channels: [DEFAULT_CHANNEL],
      posts: [makeApprovedPost()],
      connections: [DEFAULT_CONN],
    });

    const res = await publishDuePosts({
      prisma: db.prisma,
      composio: async () => new ComposioConnector({ client: fake }),
      apiUrl: "https://app.althius.com.br",
      signingSecret: "secret-1234567890",
      enabled: false,
      now: () => new Date("2027-01-10T12:05:00.000Z"),
    });

    expect(res).toEqual({ published: 0, missed: 0, failed: 0, uncertain: 0, deferred: 0 });
    expect(db.posts.get("post-1")?.status).toBe("scheduled");
    expect(fake.executions).toHaveLength(0);
  });

  it("marks posts older than 6h past scheduledAt as missed", async () => {
    const fake = new FakeComposioClient();
    const db = createFakeMarketingPrisma({
      channels: [DEFAULT_CHANNEL],
      posts: [makeApprovedPost({ scheduledAt: new Date("2027-01-10T05:00:00.000Z") })],
      connections: [DEFAULT_CONN],
    });

    const res = await publishDuePosts({
      prisma: db.prisma,
      composio: async () => new ComposioConnector({ client: fake }),
      apiUrl: "https://app.althius.com.br",
      signingSecret: "secret-1234567890",
      enabled: true,
      now: () => new Date("2027-01-10T12:00:00.000Z"),
    });

    expect(res.missed).toBe(1);
    expect(db.posts.get("post-1")?.status).toBe("missed");
    expect(fake.executions).toHaveLength(0);
  });

  it("reverts tampered post when approvedHash does not match", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "instagram");
    const post = makeApprovedPost();
    post.caption = "Caption adulterada após aprovação";
    const db = createFakeMarketingPrisma({
      channels: [DEFAULT_CHANNEL],
      posts: [post],
      connections: [DEFAULT_CONN],
    });

    const res = await publishDuePosts({
      prisma: db.prisma,
      composio: async () => new ComposioConnector({ client: fake }),
      apiUrl: "https://app.althius.com.br",
      signingSecret: "secret-1234567890",
      enabled: true,
      now: () => new Date("2027-01-10T12:05:00.000Z"),
    });

    expect(res.failed).toBe(1);
    const updated = db.posts.get("post-1");
    expect(updated?.status).toBe("proposed");
    expect(updated?.approvedHash).toBeNull();
    expect(updated?.approvedAt).toBeNull();
    expect(fake.executions).toHaveLength(0);
  });

  it("defers when channel dailyLimit for today is already reached", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "instagram");
    const publishedToday = makeApprovedPost({
      id: "post-0",
      status: "published",
      publishedAt: new Date("2027-01-10T09:00:00.000Z"),
    });
    const duePost = makeApprovedPost({ id: "post-1" });
    const db = createFakeMarketingPrisma({
      channels: [{ ...DEFAULT_CHANNEL, dailyLimit: 1 }],
      posts: [publishedToday, duePost],
      connections: [DEFAULT_CONN],
    });

    const res = await publishDuePosts({
      prisma: db.prisma,
      composio: async () => new ComposioConnector({ client: fake }),
      apiUrl: "https://app.althius.com.br",
      signingSecret: "secret-1234567890",
      enabled: true,
      now: () => new Date("2027-01-10T12:05:00.000Z"),
    });

    expect(res.deferred).toBe(1);
    expect(db.posts.get("post-1")?.status).toBe("scheduled");
    expect(db.posts.get("post-1")?.leaseUntil).toBeNull();
  });

  it("signs ?fmt=jpeg URL, polls IG status, and publishes via FakeComposio", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "instagram");
    fake.setInstagramStatusSequence(["IN_PROGRESS", "FINISHED"]);
    const db = createFakeMarketingPrisma({
      channels: [DEFAULT_CHANNEL],
      posts: [makeApprovedPost()],
      connections: [DEFAULT_CONN],
    });

    const res = await publishDuePosts({
      prisma: db.prisma,
      composio: async () => new ComposioConnector({ client: fake }),
      schemaGuard: createComposioSchemaGuard(),
      apiUrl: "https://app.althius.com.br",
      signingSecret: "secret-1234567890",
      enabled: true,
      now: () => new Date("2027-01-10T12:05:00.000Z"),
      sleep: async () => undefined,
      pollAttempts: 5,
      pollIntervalMs: 1,
    });

    expect(res).toEqual({ published: 1, missed: 0, failed: 0, uncertain: 0, deferred: 0 });
    const updated = db.posts.get("post-1");
    expect(updated?.status).toBe("published");
    expect(updated?.externalPostId).toBe("ig_media_1");
    expect(updated?.externalUrl).toBe("https://www.instagram.com/p/FAKE123/");
    expect(updated?.attempts).toBe(1);

    const createCall = fake.executions.find((e) => e.tool === "INSTAGRAM_CREATE_MEDIA_CONTAINER");
    expect(String(createCall?.args.image_url)).toContain(
      "https://app.althius.com.br/api/artifacts/art_12345678",
    );
    expect(String(createCall?.args.image_url)).toContain("fmt=jpeg");
    expect(createCall?.args.content_type).toBe("photo");
    expect(fake.executions.filter((e) => e.tool === "INSTAGRAM_GET_POST_STATUS")).toHaveLength(2);
    // Publishing is the INSTAGRAM_CREATE_POST step and carries the container id.
    const publishCall = fake.executions.find((e) => e.tool === "INSTAGRAM_CREATE_POST");
    expect(publishCall?.args.creation_id).toBe("ig_media_1");
  });

  it("signs an uploaded video artifact without the JPEG conversion", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "instagram");
    fake.setInstagramStatusSequence(["FINISHED"]);
    const db = createFakeMarketingPrisma({
      channels: [DEFAULT_CHANNEL],
      posts: [
        makeApprovedPost({
          format: "story",
          assets: [
            {
              id: "asset-v",
              postId: "post-1",
              artifactId: "art_video_1234",
              url: null,
              mimeType: "video/mp4",
              order: 0,
              width: null,
              height: null,
            },
          ],
        }),
      ],
      connections: [DEFAULT_CONN],
    });

    const res = await publishDuePosts({
      prisma: db.prisma,
      composio: async () => new ComposioConnector({ client: fake }),
      schemaGuard: createComposioSchemaGuard(),
      apiUrl: "https://app.althius.com.br",
      signingSecret: "secret-1234567890",
      enabled: true,
      now: () => new Date("2027-01-10T12:05:00.000Z"),
      sleep: async () => undefined,
      pollAttempts: 3,
      pollIntervalMs: 1,
    });

    expect(res.published).toBe(1);
    const createCall = fake.executions.find((e) => e.tool === "INSTAGRAM_CREATE_MEDIA_CONTAINER");
    const videoUrl = String(createCall?.args.video_url);
    expect(videoUrl).toContain("https://app.althius.com.br/api/artifacts/art_video_1234");
    expect(videoUrl).toContain("sig=");
    expect(videoUrl).not.toContain("fmt=");
    expect(createCall?.args.media_type).toBe("REELS");
    expect(createCall?.args.content_type).toBe("reel");
  });

  it("publishes LinkedIn posts and blocks on schema mismatch drift", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "linkedin");
    const lnChannel: StoredChannel = {
      id: "ch-ln",
      spaceId: "space-1",
      platform: "linkedin",
      accountLabel: "Althius Page",
      externalAccountId: "urn:li:organization:999",
      connectionId: "conn-ln",
      status: "connected",
      dailyLimit: 5,
    };
    const lnConn = {
      id: "conn-ln",
      spaceId: "space-1",
      userId: "user-1",
      connectorId: "composio",
      provider: "linkedin",
      status: "connected",
      displayName: "LinkedIn",
      providerRef: null,
      updatedAt: new Date("2027-01-01T00:00:00.000Z"),
    };
    const lnPost = makeApprovedPost({
      id: "post-ln",
      channelId: "ch-ln",
      platform: "linkedin",
      assets: [],
    });

    const dbOk = createFakeMarketingPrisma({
      channels: [lnChannel],
      posts: [lnPost],
      connections: [lnConn],
    });
    const okRes = await publishDuePosts({
      prisma: dbOk.prisma,
      composio: async () => new ComposioConnector({ client: fake }),
      enabled: true,
      now: () => new Date("2027-01-10T12:05:00.000Z"),
    });
    expect(okRes.published).toBe(1);
    expect(dbOk.posts.get("post-ln")?.externalPostId).toBe("urn:li:share:FAKE123");

    // Simulate schema drift on LINKEDIN_CREATE_LINKED_IN_POST.
    fake.seedToolSchema("LINKEDIN_CREATE_LINKED_IN_POST", {
      type: "object",
      properties: { author: { type: "string" }, new_required_param: { type: "string" } },
      required: ["author", "new_required_param"],
    });
    const beforeCalls = fake.executions.filter(
      (e) => e.tool === "LINKEDIN_CREATE_LINKED_IN_POST",
    ).length;
    const dbDrift = createFakeMarketingPrisma({
      channels: [lnChannel],
      posts: [
        makeApprovedPost({ id: "post-ln-2", channelId: "ch-ln", platform: "linkedin", assets: [] }),
      ],
      connections: [lnConn],
    });
    const driftRes = await publishDuePosts({
      prisma: dbDrift.prisma,
      composio: async () => new ComposioConnector({ client: fake }),
      schemaGuard: createComposioSchemaGuard(),
      enabled: true,
      now: () => new Date("2027-01-10T12:05:00.000Z"),
    });
    expect(driftRes.failed).toBe(1);
    expect(dbDrift.posts.get("post-ln-2")?.status).toBe("failed");
    expect(dbDrift.posts.get("post-ln-2")?.lastError).toContain("Input schema mismatch");
    expect(fake.executions.filter((e) => e.tool === "LINKEDIN_CREATE_LINKED_IN_POST")).toHaveLength(
      beforeCalls,
    );
  });

  it("marks post as uncertain when publish times out or returns 5xx", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "instagram");
    fake.seedToolError("INSTAGRAM_CREATE_POST", "HTTP 504 Gateway timeout");
    const db = createFakeMarketingPrisma({
      channels: [DEFAULT_CHANNEL],
      posts: [makeApprovedPost()],
      connections: [DEFAULT_CONN],
    });

    const res = await publishDuePosts({
      prisma: db.prisma,
      composio: async () => new ComposioConnector({ client: fake }),
      schemaGuard: createComposioSchemaGuard(),
      apiUrl: "https://app.althius.com.br",
      signingSecret: "secret-1234567890",
      enabled: true,
      now: () => new Date("2027-01-10T12:05:00.000Z"),
      sleep: async () => undefined,
      pollIntervalMs: 1,
    });

    expect(res.uncertain).toBe(1);
    expect(db.posts.get("post-1")?.status).toBe("uncertain");
  });

  it("fails cleanly without calling Composio when API_URL is non-public for artifact signing", async () => {
    const fake = new FakeComposioClient();
    fake.connect("user-1", "instagram");
    const db = createFakeMarketingPrisma({
      channels: [DEFAULT_CHANNEL],
      posts: [makeApprovedPost()],
      connections: [DEFAULT_CONN],
    });

    const res = await publishDuePosts({
      prisma: db.prisma,
      composio: async () => new ComposioConnector({ client: fake }),
      apiUrl: "http://localhost:3000",
      signingSecret: "secret-1234567890",
      enabled: true,
      now: () => new Date("2027-01-10T12:05:00.000Z"),
    });

    expect(res.failed).toBe(1);
    expect(db.posts.get("post-1")?.status).toBe("failed");
    expect(fake.executions).toHaveLength(0);
  });
});
