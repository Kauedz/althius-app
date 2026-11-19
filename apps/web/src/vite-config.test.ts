import { mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { USER_DEVICE_CONNECT_PATH } from "@althius/contracts";
import {
  openScreenCapability,
  SCREEN_TARGET_ENDPOINT,
  sealScreenCapability,
} from "@althius/core/node/screen-capability";
import type { ProxyOptions, UserConfig } from "vite";
import { createServer, loadConfigFromFile, preview } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEVICE_SOCKET } from "./api-proxy.js";
import { SCREEN_PROVIDER_REFUSED_403_BODY, UPSTREAM_ERROR_EXCERPT_LIMIT } from "./screen-proxy.js";

const configFile = path.resolve(import.meta.dirname, "../vite.config.ts");
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  try {
    await Promise.all(cleanup.splice(0).map((close) => close()));
  } finally {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  }
});

function upgrade(
  port: number,
  host: string,
  requestPath = USER_DEVICE_CONNECT_PATH,
  origin?: string,
) {
  return new Promise<number | undefined>((resolve, reject) => {
    const request = http.request({
      host: "127.0.0.1",
      port,
      path: requestPath,
      headers: {
        Host: host,
        ...(origin ? { Origin: origin } : {}),
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
      },
    });
    request.on("upgrade", (response, socket) => {
      socket.destroy();
      resolve(response.statusCode);
    });
    request.on("response", (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    request.on("error", reject);
    request.setTimeout(3_000, () => request.destroy(new Error("upgrade was never answered")));
    request.end();
  });
}

/** Points the config's API proxy at a stand-in API that accepts every upgrade. */
async function useStandInApi() {
  const api = http.createServer((_req, res) => res.end());
  api.on("upgrade", (_req, socket) => {
    socket.end(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
    );
  });
  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  cleanup.push(() => new Promise((resolve) => api.close(() => resolve())));
  vi.stubEnv("API_PROXY_TARGET", `http://127.0.0.1:${(api.address() as AddressInfo).port}`);
  vi.stubEnv("ALTHIUS_HOST", "app.example.test");
  vi.stubEnv("ALTHIUS_ALLOWED_HOSTS", ".team.example.test");
  vi.stubEnv("SCREEN_PROXY_SECRET", "test-screen-proxy-secret-0123456789abcdef");
  // Lingui's plugin finds its config from the working directory, as `vite` runs it.
  vi.spyOn(process, "cwd").mockReturnValue(path.dirname(configFile));
}

describe("vite.config", () => {
  it("loads and forwards only the device socket's upgrades", async () => {
    const loaded = await loadConfigFromFile({ command: "serve", mode: "production" }, configFile);
    const config = loaded?.config as UserConfig;
    for (const proxy of [config.server?.proxy, config.preview?.proxy]) {
      const upgrades = Object.entries(proxy ?? {})
        .filter(([, options]) => (options as ProxyOptions).ws)
        .map(([context]) => context);
      expect(upgrades).toEqual([DEVICE_SOCKET]);
      expect(proxy).toHaveProperty("/api");
    }
  });

  it("lets the device socket through for the hosts the preview server serves", async () => {
    await useStandInApi();
    const outDir = await mkdtemp(path.join(tmpdir(), "althius-vite-config-"));
    cleanup.push(() => rm(outDir, { recursive: true, force: true }));
    await writeFile(path.join(outDir, "index.html"), "<!doctype html>");

    // Hosts given here reach only the preview server's list, not the dev server's.
    const server = await preview({
      configFile,
      root: path.dirname(configFile),
      mode: "production",
      logLevel: "silent",
      build: { outDir },
      preview: { host: "127.0.0.1", port: 0, allowedHosts: ["preview.example.test"] },
    });
    cleanup.push(() => server.close());
    const { port } = server.httpServer.address() as AddressInfo;

    await expect(upgrade(port, "app.example.test")).resolves.toBe(101);
    await expect(upgrade(port, "a.team.example.test:443")).resolves.toBe(101);
    await expect(upgrade(port, "preview.example.test")).resolves.toBe(101);
    await expect(upgrade(port, "evil.example")).resolves.toBe(404);
  });

  it("lets the device socket through for the hosts the dev server serves", async () => {
    await useStandInApi();

    // Hosts given here reach only the dev server's list, not the preview server's.
    const server = await createServer({
      configFile,
      root: path.dirname(configFile),
      mode: "development",
      logLevel: "silent",
      server: { host: "127.0.0.1", port: 0, hmr: false, allowedHosts: ["dev.example.test"] },
    });
    cleanup.push(() => server.close());
    await server.listen();
    const { port } = server.httpServer!.address() as AddressInfo;

    await expect(upgrade(port, "app.example.test")).resolves.toBe(101);
    await expect(upgrade(port, "dev.example.test")).resolves.toBe(101);
    await expect(upgrade(port, "evil.example")).resolves.toBe(404);
  });

  it("injects capability headers into upstream HTTP and WebSocket requests and logs sanitized 4xx bodies", async () => {
    const secret = "test-screen-proxy-secret-0123456789abcdef";
    const upstreamHttpHeaders: http.IncomingHttpHeaders[] = [];
    const upstreamWsHeaders: http.IncomingHttpHeaders[] = [];
    const leakedSecret = "fake-e2b-traffic-token-999";

    const upstream = http.createServer((req, res) => {
      upstreamHttpHeaders.push(req.headers);
      if (req.url?.startsWith("/forbidden.html")) {
        res.statusCode = 403;
        res.setHeader("content-type", "text/plain");
        res.end(
          `upstream denied token=${leakedSecret} e2b-traffic-access-token: ${leakedSecret} ${"x".repeat(250)}`,
        );
        return;
      }
      res.statusCode = 200;
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end("<html><body>noVNC</body></html>");
    });
    upstream.on("upgrade", (req, socket) => {
      upstreamWsHeaders.push(req.headers);
      socket.end(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
      );
    });
    await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    cleanup.push(() => new Promise((resolve) => upstream.close(() => resolve())));
    const upstreamPort = (upstream.address() as AddressInfo).port;

    const api = http.createServer((req, res) => {
      if (req.method === "POST" && req.url === SCREEN_TARGET_ENDPOINT) {
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { path?: string };
          const opened = openScreenCapability(parsed.path, secret);
          if (!opened) {
            res.statusCode = 403;
            res.end();
            return;
          }
          res.statusCode = 200;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(opened.target));
        });
        return;
      }
      res.statusCode = 200;
      res.end();
    });
    await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
    cleanup.push(() => new Promise((resolve) => api.close(() => resolve())));

    vi.stubEnv("API_PROXY_TARGET", `http://127.0.0.1:${(api.address() as AddressInfo).port}`);
    vi.stubEnv("ALTHIUS_HOST", "app.example.test");
    vi.stubEnv("SCREEN_PROXY_SECRET", secret);
    vi.stubEnv("LOG_LEVEL", "warn");
    vi.stubEnv("LOG_FORMAT", "json");
    vi.spyOn(process, "cwd").mockReturnValue(path.dirname(configFile));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const outDir = await mkdtemp(path.join(tmpdir(), "althius-vite-screen-"));
    cleanup.push(() => rm(outDir, { recursive: true, force: true }));
    await writeFile(path.join(outDir, "index.html"), "<!doctype html>");

    const server = await preview({
      configFile,
      root: path.dirname(configFile),
      mode: "production",
      logLevel: "silent",
      build: { outDir },
      preview: { host: "127.0.0.1", port: 0 },
    });
    cleanup.push(() => server.close());
    const { port } = server.httpServer.address() as AddressInfo;

    const sealed = sealScreenCapability(
      `http://127.0.0.1:${upstreamPort}/vnc.html`,
      secret,
      "http://app.example.test",
      {
        botId: "bot-1",
        computerId: "comp-1",
        botGeneration: 1,
        computerGeneration: 1,
        controlLeaseId: null,
      },
      Date.now(),
      { "e2b-traffic-access-token": leakedSecret },
    );
    const sealedUrl = new URL(sealed);
    const capabilityBase = sealedUrl.pathname.replace(/\/vnc\.html$/, "");

    const httpGet = (requestPath: string) =>
      new Promise<{ statusCode: number | undefined; body: string }>((resolve, reject) => {
        const req = http.request({
          host: "127.0.0.1",
          port,
          path: requestPath,
          headers: {
            Host: "app.example.test",
            Origin: "http://app.example.test",
            "e2b-traffic-access-token": "client-spoofed",
          },
        });
        req.on("response", (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () =>
            resolve({ statusCode: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }),
          );
        });
        req.on("error", reject);
        req.end();
      });

    const okResponse = await httpGet(`${sealedUrl.pathname}${sealedUrl.search}`);
    expect(okResponse.statusCode).toBe(200);
    expect(upstreamHttpHeaders[0]?.["e2b-traffic-access-token"]).toBe(leakedSecret);

    await expect(
      upgrade(port, "app.example.test", `${capabilityBase}/websockify`, "http://app.example.test"),
    ).resolves.toBe(101);
    expect(upstreamWsHeaders[0]?.["e2b-traffic-access-token"]).toBe(leakedSecret);

    const refusedResponse = await httpGet(`${capabilityBase}/forbidden.html`);
    expect(refusedResponse).toEqual({
      statusCode: 403,
      body: SCREEN_PROVIDER_REFUSED_403_BODY,
    });
    expect(upstreamHttpHeaders[1]?.["e2b-traffic-access-token"]).toBe(leakedSecret);

    const warnLine = warnSpy.mock.calls
      .map((args) => args.join(" "))
      .find((line) => line.includes("screen.proxy.http_upstream_response"));
    expect(warnLine).toBeDefined();
    const logRecord = JSON.parse(warnLine!) as Record<string, unknown>;
    expect(logRecord["http.status"]).toBe(403);
    expect(typeof logRecord["screen.upstream_body"]).toBe("string");
    expect((logRecord["screen.upstream_body"] as string).length).toBeLessThanOrEqual(
      UPSTREAM_ERROR_EXCERPT_LIMIT,
    );
    expect(logRecord["screen.upstream_body"]).not.toContain(leakedSecret);
    expect(warnLine).not.toContain("headers");
  });
});
