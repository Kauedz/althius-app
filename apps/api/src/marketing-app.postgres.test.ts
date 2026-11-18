import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "../../../packages/testkit/src/index.js";
import { createApp } from "./app.js";

const describePostgres =
  process.env.VERIFY_DATABASE === "1" && process.env.DATABASE_URL
    ? describe.sequential
    : describe.skip;

const FLAGS = [
  "ASSISTANT_TODAY_VIEW_ENABLED",
  "MARKETING_ADS_DASHBOARD_ENABLED",
  "MARKETING_POSTS_ENABLED",
  "MARKETING_POST_PUBLISHING_ENABLED",
  "INSTAGRAM_ENGAGEMENT_ENABLED",
  "INSTAGRAM_ENGAGEMENT_LIKES_ENABLED",
] as const;

describePostgres("marketing and today flags app wiring", () => {
  it.each([false, true])(
    "threads the environment flags through HTTP bootstrap and the marketing routes (%s)",
    async (enabled) => {
      for (const flag of FLAGS) vi.stubEnv(flag, String(enabled));
      const dataDir = await mkdtemp(join(tmpdir(), "althius-marketing-test-"));
      const handles = await createApp({
        databaseUrl: process.env.DATABASE_URL!,
        dataDir,
        sandboxProvider: "fake",
        agentRuntime: "scripted",
        wakeupDriver: "memory",
        signupsEnabled: "true",
        webOrigin: "http://127.0.0.1:5173",
        authUrl: "http://127.0.0.1:5173",
      });
      try {
        const signup = await handles.app.request("/api/auth/sign-up/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://127.0.0.1:5173" },
          body: JSON.stringify({
            email: `marketing-${enabled}-${Date.now()}@althius.test`,
            password: "test-password-123",
            name: "Marketing tester",
          }),
        });
        expect(signup.status).toBeLessThan(400);
        const cookie = sessionCookieHeader(signup);
        const call = (procedure: string) =>
          handles.app.request(`/rpc/${procedure}`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              cookie,
              origin: "http://127.0.0.1:5173",
            },
            body: JSON.stringify({ json: {} }),
          });
        const bootstrap = await call("bootstrap");
        expect(bootstrap.status).toBe(200);
        expect(await bootstrap.json()).toMatchObject({
          json: {
            me: {
              assistantTodayViewEnabled: enabled,
              marketingFlags: {
                marketingAdsDashboardEnabled: enabled,
                marketingPostsEnabled: enabled,
                marketingPostPublishingEnabled: enabled,
                instagramEngagementEnabled: enabled,
                instagramEngagementLikesEnabled: enabled,
              },
            },
          },
        });
        const channels = await call("marketing/channels/list");
        expect(channels.status).toBe(enabled ? 200 : 404);
        const status = await call("marketing/status");
        expect(status.status).toBe(enabled ? 200 : 404);
      } finally {
        await handles.stop();
        await rm(dataDir, { recursive: true, force: true });
        vi.unstubAllEnvs();
      }
    },
  );
});
