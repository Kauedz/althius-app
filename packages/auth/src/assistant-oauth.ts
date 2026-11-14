import { createHash, randomUUID } from "node:crypto";
import { ASSISTANT_CONNECT_PATH, ASSISTANT_SCOPES } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { oauthProvider } from "@better-auth/oauth-provider";
import type { BetterAuthPlugin } from "better-auth";
import { APIError } from "better-auth/api";

/** How long a person's choice of space waits for the consent that follows it. */
const SPACE_CHOICE_MINUTES = 10;
const ACCESS_TOKEN_SECONDS = 60 * 60;
const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;

export type AssistantAccessEnv = {
  /** The address of the assistant server: the one resource the tokens are for. */
  resourceUrl: string;
  webOrigin: string;
};

const choiceKey = (userId: string) => `assistant-space:${userId}`;

/**
 * The one hash every stored token goes through, so the server that reads a token finds the same row the
 * authorization server wrote. A token is random and long, so a plain digest is enough.
 */
export function hashAssistantToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

/** Keeps the space a person is about to give an assistant; the consent reads it back. Only a space they belong to. */
export async function rememberAssistantSpace(
  prisma: Pick<PrismaClient, "spaceMember" | "verification">,
  userId: string,
  spaceId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const member = await prisma.spaceMember.findFirst({ where: { userId, spaceId } });
  if (!member) return false;
  await prisma.verification.deleteMany({ where: { identifier: choiceKey(userId) } });
  await prisma.verification.create({
    data: {
      id: randomUUID(),
      identifier: choiceKey(userId),
      value: spaceId,
      expiresAt: new Date(now.getTime() + SPACE_CHOICE_MINUTES * 60_000),
    },
  });
  return true;
}

/**
 * The space a token will be tied to: the one chosen a moment ago, or the person's only space. A person with
 * several who has not chosen gets no token, never a guess.
 */
export async function assistantSpaceFor(
  prisma: Pick<PrismaClient, "spaceMember" | "verification">,
  userId: string,
  now: Date = new Date(),
): Promise<string | null> {
  const chosen = await prisma.verification.findFirst({
    where: { identifier: choiceKey(userId), expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
  });
  if (chosen) {
    const member = await prisma.spaceMember.findFirst({ where: { userId, spaceId: chosen.value } });
    return member ? chosen.value : null;
  }
  const spaces = await prisma.spaceMember.findMany({
    where: { userId },
    select: { spaceId: true },
    take: 2,
  });
  return spaces.length === 1 ? (spaces[0]?.spaceId ?? null) : null;
}

/**
 * Lets other assistants sign in as a person, with their consent, and read what they can read. One resource, one
 * scope to read; no signing keys, so every token is an opaque one the database can revoke at once.
 */
export function assistantOauth(
  prisma: Pick<PrismaClient, "spaceMember" | "verification">,
  env: AssistantAccessEnv,
): BetterAuthPlugin {
  const page = (step: string) => new URL(`${ASSISTANT_CONNECT_PATH}/${step}`, env.webOrigin).href;
  return oauthProvider({
    loginPage: page("sign-in"),
    consentPage: page("consent"),
    // Every authorization passes the space step once; it shows nothing to someone with a single space.
    postLogin: {
      page: page("space"),
      shouldRedirect: ({ isContinuation }) => !isContinuation,
      consentReferenceId: async ({ user }) => {
        const spaceId = await assistantSpaceFor(prisma, user.id);
        if (!spaceId) throw new APIError("BAD_REQUEST", { message: "Choose a space first" });
        return spaceId;
      },
    },
    scopes: [...ASSISTANT_SCOPES],
    grantTypes: ["authorization_code", "refresh_token"],
    // Claude, ChatGPT and Grok register themselves; the person consents before any of them reads anything.
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientRegistrationDefaultApplicationType: "infer",
    disableJwtPlugin: true,
    storeTokens: { hash: (token) => hashAssistantToken(token) },
    resources: [
      { identifier: env.resourceUrl, name: "Althius", allowedScopes: [...ASSISTANT_SCOPES] },
    ],
    enforcePerClientResources: false,
    accessTokenExpiresIn: ACCESS_TOKEN_SECONDS,
    refreshTokenExpiresIn: REFRESH_TOKEN_SECONDS,
  }) as BetterAuthPlugin;
}
