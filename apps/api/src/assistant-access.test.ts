import { hashAssistantToken } from "@althius/auth";
import { currentDbContext } from "@althius/db";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const served = vi.hoisted(() => ({
  serveAssistantRequest: vi.fn(),
}));

vi.mock("@althius/adapters", () => served);

import {
  ASSISTANT_CALLS_PER_MINUTE,
  bearerToken,
  mountAssistantAccess,
  revokeAssistant,
  verifyAssistantToken,
} from "./assistant-access.js";

const ORIGIN = "https://app.example";
const RESOURCE = `${ORIGIN}/api/mcp`;
const NOW = new Date("2026-11-01T12:00:00.000Z");
const TOKEN = "a-long-random-access-token";

function tokenRow(overrides: Record<string, unknown> = {}) {
  return {
    clientId: "client-1",
    userId: "user-1",
    referenceId: "space-1",
    scopes: ["althius:read", "offline_access"],
    resources: [RESOURCE],
    revoked: null,
    expiresAt: new Date(NOW.getTime() + 3_600_000),
    client: { disabled: false },
    ...overrides,
  };
}

function fakePrisma(row: Record<string, unknown> | null = tokenRow()) {
  return {
    oauthAccessToken: { findUnique: vi.fn(async () => row) },
    oauthConsent: { findFirst: vi.fn(async () => ({ id: "consent-1" })) },
    spaceMember: { findFirst: vi.fn(async () => ({ id: "member-1" })) },
    securityEvent: { count: vi.fn(async () => 0) },
  };
}

describe("bearerToken", () => {
  it("reads one bearer token and nothing else", () => {
    expect(bearerToken("Bearer abc")).toBe("abc");
    expect(bearerToken("bearer abc")).toBe("abc");
    expect(bearerToken("Basic abc")).toBeNull();
    expect(bearerToken("Bearer a b")).toBeNull();
    expect(bearerToken(undefined)).toBeNull();
    expect(bearerToken(`Bearer ${"x".repeat(600)}`)).toBeNull();
  });
});

describe("verifyAssistantToken", () => {
  const verify = (prisma: ReturnType<typeof fakePrisma>) =>
    verifyAssistantToken(prisma as never, TOKEN, RESOURCE, NOW);

  it("looks the token up by its hash and names the person, the space and the assistant", async () => {
    const prisma = fakePrisma();
    expect(await verify(prisma)).toEqual({
      userId: "user-1",
      spaceId: "space-1",
      clientId: "client-1",
    });
    expect(prisma.oauthAccessToken.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { token: hashAssistantToken(TOKEN) } }),
    );
  });

  it.each([
    ["unknown", null],
    ["revoked", tokenRow({ revoked: NOW })],
    ["expired", tokenRow({ expiresAt: new Date(NOW.getTime() - 1) })],
    ["made for another resource", tokenRow({ resources: ["https://other.example/mcp"] })],
    ["without the reading scope", tokenRow({ scopes: ["offline_access"] })],
    ["from a client turned off", tokenRow({ client: { disabled: true } })],
    ["not tied to a space", tokenRow({ referenceId: null })],
    ["not tied to a person", tokenRow({ userId: null })],
  ])("turns away a token that is %s", async (_name, row) => {
    expect(await verify(fakePrisma(row))).toBeNull();
  });

  it("turns away a token whose consent was withdrawn", async () => {
    const prisma = fakePrisma();
    prisma.oauthConsent.findFirst.mockResolvedValue(null as never);
    expect(await verify(prisma)).toBeNull();
  });

  it("turns away a token for a space the person has left", async () => {
    const prisma = fakePrisma();
    prisma.spaceMember.findFirst.mockResolvedValue(null as never);
    expect(await verify(prisma)).toBeNull();
  });

  it("accepts a token that names no resource, since only this server takes these tokens", async () => {
    expect(await verify(fakePrisma(tokenRow({ resources: [] })))).not.toBeNull();
  });
});

describe("revokeAssistant", () => {
  it("withdraws the consent and every token of one assistant in one space of one person, together", async () => {
    const calls: Array<[string, unknown]> = [];
    const record = (name: string) =>
      vi.fn(async (args: unknown) => {
        calls.push([name, args]);
        return { count: 1 };
      });
    const tx = {
      oauthConsent: { deleteMany: record("consent") },
      oauthAccessToken: { updateMany: record("access") },
      oauthRefreshToken: { updateMany: record("refresh") },
    };
    // Like the row-security client: a batch $transaction([...]) cannot carry the database context.
    const prisma = {
      $transaction: vi.fn(async (work: unknown) => {
        if (typeof work !== "function") throw new Error("batch transaction");
        return work(tx);
      }),
    };
    await revokeAssistant(
      prisma as never,
      { userId: "user-1", spaceId: "space-1" },
      "client-1",
      NOW,
    );
    const own = { clientId: "client-1", userId: "user-1", referenceId: "space-1" };
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      ["consent", { where: own }],
      ["access", { where: { ...own, revoked: null }, data: { revoked: NOW } }],
      ["refresh", { where: { ...own, revoked: null }, data: { revoked: NOW } }],
    ]);
  });
});

describe("the assistant endpoint", () => {
  const handleAuth = vi.fn();

  function build(prisma = fakePrisma()) {
    const app = new Hono();
    mountAssistantAccess(app, {
      prisma: prisma as never,
      authUrl: ORIGIN,
      handleAuth,
      clientIp: () => "203.0.113.7",
      now: () => NOW,
    });
    const post = (token?: string) =>
      app.request("/api/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: "{}",
      });
    return { app, post, prisma };
  }

  beforeEach(() => {
    vi.resetAllMocks();
    handleAuth.mockImplementation(
      async () => new Response(JSON.stringify({ issuer: `${ORIGIN}/api/auth` })),
    );
    served.serveAssistantRequest.mockImplementation(async () => new Response("served"));
  });

  it("asks for a sign-in and says where to find out how", async () => {
    const response = await build().post();
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      `Bearer resource_metadata="${ORIGIN}/api/mcp/resource-metadata", scope="althius:read"`,
    );
  });

  it("says the token is invalid when it does not check out", async () => {
    const response = await build(fakePrisma(null)).post("nope");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain('error="invalid_token"');
    expect(served.serveAssistantRequest).not.toHaveBeenCalled();
  });

  it("slows down an address that keeps sending tokens that do not check out", async () => {
    const { post } = build(fakePrisma(null));
    let last = 0;
    for (let attempt = 0; attempt < 35; attempt++) last = (await post("nope")).status;
    expect(last).toBe(429);
  });

  it("serves a valid token inside the person's own space and nowhere else", async () => {
    let seen: unknown;
    served.serveAssistantRequest.mockImplementation(async () => {
      seen = currentDbContext();
      return new Response("served");
    });
    const response = await build().post(TOKEN);
    expect(await response.text()).toBe("served");
    expect(seen).toEqual({ kind: "tenant", spaceId: "space-1", userId: "user-1" });
    expect(served.serveAssistantRequest.mock.calls[0]?.[1]).toMatchObject({
      actor: { userId: "user-1", spaceId: "space-1" },
    });
  });

  it("stops a person whose assistants made too many calls this minute", async () => {
    const prisma = fakePrisma();
    prisma.securityEvent.count.mockResolvedValue(ASSISTANT_CALLS_PER_MINUTE as never);
    const response = await build(prisma).post(TOKEN);
    expect(response.status).toBe(429);
    expect(served.serveAssistantRequest).not.toHaveBeenCalled();
  });

  it("answers only POST", async () => {
    const { app } = build();
    for (const method of ["GET", "DELETE"]) {
      const response = await app.request("/api/mcp", { method });
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("POST");
    }
  });

  it("publishes where a person signs in, on both of the paths clients try", async () => {
    const { app } = build();
    for (const path of [
      "/api/mcp/resource-metadata",
      "/.well-known/oauth-protected-resource/api/mcp",
    ]) {
      const body = await (await app.request(path)).json();
      expect(body).toMatchObject({
        resource: RESOURCE,
        authorization_servers: [`${ORIGIN}/api/auth`],
        scopes_supported: ["althius:read"],
      });
    }
    expect((await app.request("/.well-known/oauth-authorization-server/api/auth")).status).toBe(
      200,
    );
  });
});
