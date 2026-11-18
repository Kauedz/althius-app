import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isPublicApiUrl } from "@althius/core";
import { describe, expect, it, vi } from "vitest";
import { approveContentPost, computeContentPostHash, updateContentPost } from "./marketing.js";

const now = new Date("2026-11-18T12:00:00.000Z");

describe("marketing post hash & approval rules", () => {
  it("validates public HTTPS API_URL correctly", () => {
    expect(isPublicApiUrl("https://app.althius.com.br")).toBe(true);
    expect(isPublicApiUrl("http://app.althius.com.br")).toBe(false);
    expect(isPublicApiUrl("http://127.0.0.1:3100")).toBe(false);
    expect(isPublicApiUrl("https://localhost:3100")).toBe(false);
    expect(isPublicApiUrl("https://192.168.1.10")).toBe(false);
    expect(isPublicApiUrl("")).toBe(false);
  });

  it("blocks approval when channel needs_reconnect or post has images on non-public API_URL", async () => {
    const basePost = {
      id: "post-1",
      spaceId: "space-1",
      channelId: "ch-1",
      platform: "instagram",
      format: "carousel",
      title: "Launch",
      caption: "Hello world",
      hashtags: ["#b2b"],
      status: "proposed",
      scheduledAt: null,
      publishedAt: null,
      externalPostId: null,
      externalUrl: null,
      approvedByUserId: null,
      approvedAt: null,
      approvedHash: null,
      proposedByBotId: "bot-1",
      lastError: null,
      attempts: 0,
      createdAt: now,
      updatedAt: now,
      assets: [
        {
          id: "asset-1",
          postId: "post-1",
          artifactId: "art-1",
          url: null,
          mimeType: "image/jpeg",
          order: 0,
          width: 1080,
          height: 1350,
        },
      ],
    };

    const reconnectPrisma = {
      contentPost: { findFirst: vi.fn(async () => basePost), updateMany: vi.fn() },
      marketingChannel: { findFirst: vi.fn(async () => ({ status: "needs_reconnect" })) },
    };
    expect(
      await approveContentPost(reconnectPrisma as never, "space-1", {
        id: "post-1",
        userId: "user-1",
        apiUrl: "https://app.althius.com.br",
      }),
    ).toEqual({
      ok: false,
      error: "needs_reconnect: Channel must be connected before approval.",
    });

    const connectedPrisma = {
      contentPost: { findFirst: vi.fn(async () => basePost), updateMany: vi.fn() },
      marketingChannel: { findFirst: vi.fn(async () => ({ status: "connected" })) },
    };
    expect(
      await approveContentPost(connectedPrisma as never, "space-1", {
        id: "post-1",
        userId: "user-1",
        apiUrl: "http://127.0.0.1:3100",
      }),
    ).toEqual({
      ok: false,
      error: "api_url_not_public: Public HTTPS API_URL is required for posts with media assets.",
    });

    expect(
      await approveContentPost(connectedPrisma as never, "space-1", {
        id: "post-1",
        userId: "user-1",
        apiUrl: "https://app.althius.com.br",
        isBot: true,
      }),
    ).toEqual({
      ok: false,
      error: "Bots cannot approve posts.",
    });
  });

  it("keeps approvedHash when human only reschedules, clears on content edit or bot edit", async () => {
    const hash = computeContentPostHash({
      channelId: null,
      platform: "linkedin",
      format: "post",
      title: "Launch",
      caption: "Initial caption",
      hashtags: ["#b2b"],
      assets: [],
    });
    const approvedPost = {
      id: "post-1",
      spaceId: "space-1",
      channelId: null,
      platform: "linkedin",
      format: "post",
      title: "Launch",
      caption: "Initial caption",
      hashtags: ["#b2b"],
      status: "approved",
      scheduledAt: null,
      publishedAt: null,
      externalPostId: null,
      externalUrl: null,
      approvedByUserId: "user-1",
      approvedAt: now,
      approvedHash: hash,
      proposedByBotId: null,
      lastError: null,
      attempts: 0,
      createdAt: now,
      updatedAt: now,
      assets: [],
    };
    const updateCalls: Array<Record<string, unknown>> = [];
    const prisma = {
      contentPost: {
        findFirst: vi.fn(async () => approvedPost),
        update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          updateCalls.push(data);
          return { ...approvedPost, ...data };
        }),
      },
      contentAsset: { deleteMany: vi.fn(), createMany: vi.fn() },
      marketingChannel: { findFirst: vi.fn() },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
    };

    // Human updates only scheduledAt -> keeps approvedHash
    await updateContentPost(prisma as never, "space-1", {
      id: "post-1",
      scheduledAt: "2026-11-21T14:00:00.000Z",
      isBot: false,
    });
    expect(updateCalls[0]).not.toHaveProperty("approvedHash", null);

    // Human updates caption -> clears approvedHash and reverts to proposed
    await updateContentPost(prisma as never, "space-1", {
      id: "post-1",
      caption: "Edited caption",
      isBot: false,
    });
    expect(updateCalls[1]).toMatchObject({ status: "proposed", approvedHash: null });

    // Bot updates only scheduledAt -> still clears approvedHash and reverts to proposed
    await updateContentPost(prisma as never, "space-1", {
      id: "post-1",
      scheduledAt: "2026-11-22T14:00:00.000Z",
      isBot: true,
    });
    expect(updateCalls[2]).toMatchObject({ status: "proposed", approvedHash: null });
  });

  it("enables RLS with tenant and system policies on all marketing_core tables", () => {
    const sqlPath = join(
      fileURLToPath(new URL(".", import.meta.url)),
      "../prisma/migrations/20270105140000_marketing_core/migration.sql",
    );
    const sql = readFileSync(sqlPath, "utf8");
    for (const table of ["marketing_channels", "content_posts", "content_assets"]) {
      expect(sql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`CREATE POLICY ${table}_tenant ON "${table}"`);
      expect(sql).toContain(`CREATE POLICY ${table}_system ON "${table}"`);
    }
  });
});
