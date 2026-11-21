import { serveAssistantRequest } from "@althius/adapters";
import { hashAssistantToken } from "@althius/auth";
import {
  ASSISTANT_MCP_PATH,
  ASSISTANT_READ_SCOPE,
  ASSISTANT_RESOURCE_METADATA_PATH,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { recordSecurityEvent, runAsSystem, runAsTenant } from "@althius/db";
import type { Context, Hono } from "hono";
import { throttleKey, windowCounter } from "./window-counter.js";

/** Whom a valid token speaks for, and where: one person, one space, one assistant. */
export type AssistantGrant = { userId: string; spaceId: string; clientId: string };

/** Tool calls one person's assistants may make a minute, across every instance. */
export const ASSISTANT_CALLS_PER_MINUTE = 60;
/** Refused attempts one address may make a minute before it is told to wait. */
const FAILED_ATTEMPTS_PER_MINUTE = 30;
const MAX_TOKEN_LENGTH = 512;

export function bearerToken(header: string | undefined): string | null {
  const match = header?.match(/^Bearer +(\S+)$/i);
  return match?.[1] && match[1].length <= MAX_TOKEN_LENGTH ? match[1] : null;
}

/**
 * The grant behind a token, or null for anything that should not be let in: unknown, expired or revoked, made for
 * another resource, without the reading scope, from a client that was turned off, whose consent was withdrawn, or
 * for a space the person has left.
 */
export async function verifyAssistantToken(
  prisma: PrismaClient,
  bearer: string,
  resourceUrl: string,
  now: Date = new Date(),
): Promise<AssistantGrant | null> {
  const token = await prisma.oauthAccessToken.findUnique({
    where: { token: hashAssistantToken(bearer) },
    include: { client: { select: { disabled: true } } },
  });
  if (!token || token.revoked || token.expiresAt <= now) return null;
  const { userId, referenceId: spaceId } = token;
  if (!userId || !spaceId || token.client.disabled) return null;
  if (!token.scopes.includes(ASSISTANT_READ_SCOPE)) return null;
  if (token.resources.length > 0 && !token.resources.includes(resourceUrl)) return null;
  const [consent, member] = await Promise.all([
    prisma.oauthConsent.findFirst({
      where: { clientId: token.clientId, userId, referenceId: spaceId },
      select: { id: true },
    }),
    prisma.spaceMember.findFirst({ where: { userId, spaceId }, select: { id: true } }),
  ]);
  return consent && member ? { userId, spaceId, clientId: token.clientId } : null;
}

/**
 * Ends one assistant's access to one space of one person, at once: the consent goes with the tokens, so even a token
 * that slipped past the revoke finds no consent and is turned away.
 */
export async function revokeAssistant(
  prisma: PrismaClient,
  owner: { userId: string; spaceId: string },
  clientId: string,
  now: Date = new Date(),
): Promise<void> {
  const own = { clientId, userId: owner.userId, referenceId: owner.spaceId };
  // Interactive, not a batch: the row-security client refuses a batch, which cannot carry the database context.
  await prisma.$transaction(async (tx) => {
    await tx.oauthConsent.deleteMany({ where: own });
    await tx.oauthAccessToken.updateMany({
      where: { ...own, revoked: null },
      data: { revoked: now },
    });
    await tx.oauthRefreshToken.updateMany({
      where: { ...own, revoked: null },
      data: { revoked: now },
    });
  });
}

export type AssistantAccessDeps = {
  prisma: PrismaClient;
  /** The public origin of the app, which is where assistants find the server and its sign-in. */
  authUrl: string;
  /** Serves Better Auth's own routes, for the metadata the authorization server publishes. */
  handleAuth: (request: Request) => Promise<Response>;
  clientIp: (c: Context) => string | undefined;
  now?: () => Date;
};

/**
 * The server other assistants connect to: a POST endpoint that speaks MCP, and the two discovery documents that
 * tell an assistant how to sign a person in. It keeps nothing in memory between requests, so any instance answers.
 */
export function mountAssistantAccess(app: Hono, deps: AssistantAccessDeps): void {
  const now = deps.now ?? (() => new Date());
  const resourceUrl = new URL(ASSISTANT_MCP_PATH, deps.authUrl).href;
  const metadataUrl = new URL(ASSISTANT_RESOURCE_METADATA_PATH, deps.authUrl).href;
  const serverMetadataUrl = new URL(
    "/api/auth/.well-known/oauth-authorization-server",
    deps.authUrl,
  );
  const refused = windowCounter(60_000);

  const authorizationServer = async () =>
    runAsSystem("assistant discovery", () =>
      deps.handleAuth(new Request(serverMetadataUrl, { headers: { accept: "application/json" } })),
    );

  const resourceMetadata = async () => {
    const metadata = (await (await authorizationServer()).json()) as { issuer?: string };
    return {
      resource: resourceUrl,
      authorization_servers: [metadata.issuer ?? new URL("/api/auth", deps.authUrl).href],
      scopes_supported: [ASSISTANT_READ_SCOPE],
      bearer_methods_supported: ["header"],
      resource_name: "Althius",
    };
  };
  const serveResourceMetadata = async (c: Context) => c.json(await resourceMetadata());

  app.get(ASSISTANT_RESOURCE_METADATA_PATH, serveResourceMetadata);
  app.get(`/.well-known/oauth-protected-resource${ASSISTANT_MCP_PATH}`, serveResourceMetadata);
  // Where RFC 8414 looks for the metadata of an issuer that lives under a path.
  app.get("/.well-known/oauth-authorization-server/api/auth", () => authorizationServer());

  app.on(["GET", "DELETE"], ASSISTANT_MCP_PATH, (c) =>
    c.json({ error: "Method not allowed" }, 405, { allow: "POST" }),
  );

  const challenge = (error?: "invalid_token") => {
    const attributes = [
      `resource_metadata="${metadataUrl}"`,
      `scope="${ASSISTANT_READ_SCOPE}"`,
      ...(error ? [`error="${error}"`] : []),
    ];
    return new Response(JSON.stringify({ error: error ?? "unauthorized" }), {
      status: 401,
      headers: {
        "content-type": "application/json",
        "www-authenticate": `Bearer ${attributes.join(", ")}`,
        "cache-control": "no-store",
      },
    });
  };

  app.post(ASSISTANT_MCP_PATH, async (c) => {
    const bearer = bearerToken(c.req.header("authorization"));
    if (!bearer) return challenge();
    const grant = await runAsSystem("assistant token", () =>
      verifyAssistantToken(deps.prisma, bearer, resourceUrl, now()),
    );
    if (!grant) {
      const ip = throttleKey(deps.clientIp(c));
      if (refused(ip) > FAILED_ATTEMPTS_PER_MINUTE) {
        return c.json({ error: "Too many attempts" }, 429, { "retry-after": "60" });
      }
      return challenge("invalid_token");
    }
    const since = new Date(now().getTime() - 60_000);
    const recent = await runAsSystem("assistant rate limit", () =>
      deps.prisma.securityEvent.count({
        where: { userId: grant.userId, type: "assistant.tool_call", createdAt: { gt: since } },
      }),
    );
    if (recent >= ASSISTANT_CALLS_PER_MINUTE) {
      await recordSecurityEvent({
        type: "rate_limit.hit",
        userId: grant.userId,
        spaceId: grant.spaceId,
        metadata: { path: ASSISTANT_MCP_PATH },
      });
      return c.json({ error: "Too many requests" }, 429, { "retry-after": "60" });
    }
    const actor = { userId: grant.userId, spaceId: grant.spaceId };
    return runAsTenant(actor, () =>
      serveAssistantRequest(c.req.raw, {
        prisma: deps.prisma,
        actor,
        now,
        onCall: ({ tool, ok }) =>
          recordSecurityEvent({
            type: "assistant.tool_call",
            ...actor,
            metadata: { tool, ok, clientId: grant.clientId },
          }),
      }),
    );
  });
}
