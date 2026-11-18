import type { PrismaClient } from "@althius/db";
import { call } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import { createRouter, type RouterDeps } from "../router.js";

const actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "owner@example.com",
  isDeploymentOwner: false,
};

function mockDeps(
  overrides: {
    marketingPostsEnabled?: boolean;
    marketingAdsDashboardEnabled?: boolean;
    apiUrl?: string;
    channelStatus?: string;
  } = {},
) {
  const now = new Date("2026-11-18T12:00:00.000Z");
  let channel = {
    id: "ch-1",
    spaceId: "space-1",
    platform: "instagram",
    accountLabel: "@acme",
    externalAccountId: "ig-1",
    connectionId: "conn-1",
    status: overrides.channelStatus ?? "connected",
    dailyLimit: 5,
    lastError: null,
    lastVerifiedAt: now,
    createdByUserId: "user-1",
    createdAt: now,
    updatedAt: now,
  };
  let post = {
    id: "post-1",
    spaceId: "space-1",
    channelId: "ch-1",
    platform: "instagram",
    format: "post",
    title: "Launch",
    caption: "Hello B2B world",
    hashtags: ["#althius"],
    status: "draft",
    scheduledAt: null as Date | null,
    publishedAt: null as Date | null,
    externalPostId: null as string | null,
    externalUrl: null as string | null,
    approvedByUserId: null as string | null,
    approvedAt: null as Date | null,
    approvedHash: null as string | null,
    proposedByBotId: null as string | null,
    lastError: null as string | null,
    attempts: 0,
    createdAt: now,
    updatedAt: now,
    assets: [] as Array<{
      id: string;
      postId: string;
      artifactId: string | null;
      url: string | null;
      mimeType: string;
      order: number;
      width: number | null;
      height: number | null;
    }>,
  };

  const prisma = {
    marketingChannel: {
      findMany: vi.fn(async () => [channel]),
      findFirst: vi.fn(async () => channel),
      upsert: vi.fn(async () => channel),
      updateMany: vi.fn(async ({ data }: { data: Partial<typeof channel> }) => {
        channel = { ...channel, ...data };
        return { count: 1 };
      }),
    },
    contentPost: {
      findMany: vi.fn(async () => [post]),
      findFirst: vi.fn(async () => post),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        post = { ...post, ...(data as Partial<typeof post>), assets: [] };
        return post;
      }),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        post = { ...post, ...(data as Partial<typeof post>) };
        return post;
      }),
      updateMany: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        post = { ...post, ...(data as Partial<typeof post>) };
        return { count: 1 };
      }),
    },
    contentAsset: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
      createMany: vi.fn(async () => ({ count: 0 })),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  } as unknown as PrismaClient;

  return {
    prisma,
    env: {
      marketingPostsEnabled: overrides.marketingPostsEnabled ?? false,
      marketingAdsDashboardEnabled: overrides.marketingAdsDashboardEnabled ?? false,
      apiUrl: overrides.apiUrl ?? "https://app.althius.com.br",
      agentRuntime: "mock",
      defaultProvider: "anthropic",
      defaultModel: "claude",
      webOrigin: "http://localhost:5173",
    },
  } as unknown as RouterDeps;
}

describe("marketing routes", () => {
  it("returns NOT_FOUND across marketing endpoints when flags are off", async () => {
    const router = createRouter(mockDeps({ marketingPostsEnabled: false }));
    await expect(
      call(router.marketing.status, undefined, { context: { actor } }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      call(router.marketing.posts.list, undefined, { context: { actor } }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("supports status, post approval, and schedule updates when MARKETING_POSTS_ENABLED=true", async () => {
    const router = createRouter(mockDeps({ marketingPostsEnabled: true }));
    const status = await call(router.marketing.status, undefined, { context: { actor } });
    expect(status.apiUrlPublic).toBe(true);
    expect(status.connections.instagram).toBe("ok");

    const approved = await call(
      router.marketing.posts.approve,
      { id: "post-1" },
      { context: { actor } },
    );
    expect(approved.status).toBe("approved");
    expect(approved.approvedHash).toBeTruthy();

    const rescheduled = await call(
      router.marketing.posts.schedule,
      { id: "post-1", scheduledAt: "2026-11-22T15:00:00.000Z" },
      { context: { actor } },
    );
    expect(rescheduled.approvedHash).toBe(approved.approvedHash);
    expect(rescheduled.status).toBe("approved");
  });
});
