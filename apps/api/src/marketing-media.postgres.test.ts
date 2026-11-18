import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { signArtifactDownloadUrl } from "@althius/core/node/artifact-url";
import { describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "../../../packages/testkit/src/index.js";
import { createApp } from "./app.js";

const describePostgres =
  process.env.VERIFY_DATABASE === "1" && process.env.DATABASE_URL
    ? describe.sequential
    : describe.skip;

const ORIGIN = "http://127.0.0.1:5173";
const ENCRYPTION_KEY = "test-encryption-key-with-enough-length-32";
const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const MP4 = Uint8Array.from([
  0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69, 0x73, 0x6f, 0x6d,
]);

async function boot(marketingEnabled: boolean, withBot = true) {
  vi.stubEnv("MARKETING_POSTS_ENABLED", String(marketingEnabled));
  vi.stubEnv("ENCRYPTION_KEY", ENCRYPTION_KEY);
  const dataDir = await mkdtemp(join(tmpdir(), "althius-marketing-media-"));
  const handles = await createApp({
    databaseUrl: process.env.DATABASE_URL!,
    dataDir,
    sandboxProvider: "fake",
    agentRuntime: "scripted",
    wakeupDriver: "memory",
    signupsEnabled: "true",
    webOrigin: ORIGIN,
    authUrl: ORIGIN,
  });
  const signup = await handles.app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({
      email: `media-${Date.now()}-${Math.random().toString(36).slice(2)}@althius.test`,
      password: "test-password-123",
      name: "Media tester",
    }),
  });
  expect(signup.status).toBeLessThan(400);
  const cookie = sessionCookieHeader(signup);
  const upload = (
    bytes: Uint8Array,
    type: string,
    name: string,
    opts: { cookie?: string | null; platform?: string } = {},
  ) =>
    handles.app.request("/api/marketing/media", {
      method: "POST",
      headers: {
        "content-type": type,
        "content-length": String(bytes.byteLength),
        "x-file-name": encodeURIComponent(name),
        ...(opts.platform ? { "x-marketing-platform": opts.platform } : {}),
        origin: ORIGIN,
        ...(opts.cookie === null ? {} : { cookie: opts.cookie ?? cookie }),
      },
      body: Buffer.from(bytes),
    });
  const rpc = (procedure: string, json: unknown) =>
    handles.app.request(`/rpc/${procedure}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, origin: ORIGIN },
      body: JSON.stringify({ json }),
    });
  if (withBot) {
    const bot = await rpc("bots/create", {
      name: "Media fixture",
      title: "",
      description: "",
      instructions: "Keep files.",
      notifyOnFinish: false,
    });
    expect(bot.status).toBe(200);
  }
  const stop = async () => {
    await handles.stop();
    await rm(dataDir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  };
  return { handles, upload, rpc, stop, cookie };
}

describePostgres("marketing media upload", () => {
  it("stores an upload and serves it through a signed public URL", async () => {
    const ctx = await boot(true);
    try {
      const png = await ctx.upload(PNG, "image/png", "capa final.png");
      expect(png.status).toBe(200);
      const body = (await png.json()) as {
        artifactId: string;
        mimeType: string;
        kind: string;
        size: number;
        name: string;
      };
      expect(body).toMatchObject({
        mimeType: "image/png",
        kind: "image",
        size: PNG.byteLength,
        name: "capa final.png",
      });

      // Publish time signs the URL; no cookie is needed to fetch it.
      const fetchSigned = async (artifactId: string) => {
        const signed = signArtifactDownloadUrl({
          baseUrl: "https://app.althius.com.br",
          secret: ENCRYPTION_KEY,
          artifactId,
        });
        const url = new URL(signed!);
        return ctx.handles.app.request(`${url.pathname}${url.search}`);
      };
      const pngRes = await fetchSigned(body.artifactId);
      expect(pngRes.status).toBe(200);
      expect(pngRes.headers.get("content-type")).toBe("image/png");
      expect(new Uint8Array(await pngRes.arrayBuffer())).toEqual(PNG);

      const video = await ctx.upload(MP4, "video/mp4", "clip.mp4");
      expect(video.status).toBe(200);
      const videoBody = (await video.json()) as { artifactId: string };
      expect(videoBody).toMatchObject({ mimeType: "video/mp4", kind: "video" });
      const videoRes = await fetchSigned(videoBody.artifactId);
      expect(videoRes.status).toBe(200);
      expect(videoRes.headers.get("content-type")).toBe("video/mp4");
      expect(new Uint8Array(await videoRes.arrayBuffer())).toEqual(MP4);

      const assetOwn = await ctx.rpc("marketing/posts/create", {
        platform: "instagram",
        caption: "legenda",
        assets: [{ artifactId: body.artifactId, mimeType: "video/mp4" }],
      });
      expect(assetOwn.status).toBe(200);
      const created = (await assetOwn.json()) as {
        json: { assets: Array<{ artifactId: string; mimeType: string }> };
      };
      // The stored type wins over what the client claimed.
      expect(created.json.assets[0]).toMatchObject({
        artifactId: body.artifactId,
        mimeType: "image/png",
      });

      const foreign = await ctx.rpc("marketing/posts/create", {
        platform: "instagram",
        caption: "legenda",
        assets: [{ artifactId: "cmnotmine000000000000000" }],
      });
      expect(foreign.status).toBe(400);
    } finally {
      await ctx.stop();
    }
  });

  it("rejects bad uploads", async () => {
    const ctx = await boot(true);
    try {
      expect((await ctx.upload(PNG, "image/png", "a.png", { cookie: null })).status).toBe(401);
      expect((await ctx.upload(PNG, "application/pdf", "a.pdf")).status).toBe(415);
      // Declared as a video but the bytes are a PNG.
      expect((await ctx.upload(PNG, "video/mp4", "a.mp4")).status).toBe(415);
      // MOV is an Instagram-only type.
      expect(
        (await ctx.upload(MP4, "video/quicktime", "a.mov", { platform: "linkedin" })).status,
      ).toBe(415);
      const big = new Uint8Array(8 * 1024 * 1024 + 1);
      big.set(PNG);
      expect((await ctx.upload(big, "image/png", "big.png")).status).toBe(413);
      expect((await ctx.upload(new Uint8Array(0), "image/png", "e.png")).status).toBe(413);
    } finally {
      await ctx.stop();
    }
  });

  it("asks for a bot first when the Space has none", async () => {
    const ctx = await boot(true, false);
    try {
      expect((await ctx.upload(PNG, "image/png", "a.png")).status).toBe(409);
    } finally {
      await ctx.stop();
    }
  });

  it("is not found while marketing posts are off", async () => {
    const ctx = await boot(false);
    try {
      expect((await ctx.upload(PNG, "image/png", "a.png")).status).toBe(404);
    } finally {
      await ctx.stop();
    }
  });
});
