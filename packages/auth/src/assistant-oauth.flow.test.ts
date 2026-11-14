import { createHash, randomBytes } from "node:crypto";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { describe, expect, it, vi } from "vitest";
import { assistantOauth, hashAssistantToken, rememberAssistantSpace } from "./assistant-oauth.js";

const ORIGIN = "http://localhost:3000";
const RESOURCE = `${ORIGIN}/api/mcp`;
const REDIRECT = "http://127.0.0.1:8123/callback";

/** The whole sign-in an assistant goes through, against the real OAuth provider and an in-memory database. */
async function harness(spaces: string[]) {
  const db: Record<string, Array<Record<string, unknown>>> = {
    user: [],
    session: [],
    account: [],
    verification: [],
    oauthClient: [],
    oauthResource: [],
    oauthClientResource: [],
    oauthAccessToken: [],
    oauthRefreshToken: [],
    oauthConsent: [],
    oauthClientAssertion: [],
  };
  // The two tables the plugin's hooks read through Prisma, answered from the same memory.
  const prisma = {
    spaceMember: {
      findFirst: vi.fn(async ({ where }: { where: { spaceId?: string } }) =>
        where.spaceId === undefined || spaces.includes(where.spaceId) ? { id: "member" } : null,
      ),
      findMany: vi.fn(async () => spaces.map((spaceId) => ({ spaceId })).slice(0, 2)),
    },
    verification: {
      deleteMany: vi.fn(async ({ where }: { where: { identifier: string } }) => {
        db.choice = (db.choice ?? []).filter((row) => row.identifier !== where.identifier);
        return { count: 1 };
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        db.choice = [...(db.choice ?? []), { ...data, createdAt: new Date() }];
        return data;
      }),
      findFirst: vi.fn(
        async ({ where }: { where: { identifier: string; expiresAt: { gt: Date } } }) =>
          (db.choice ?? []).find(
            (row) =>
              row.identifier === where.identifier && (row.expiresAt as Date) > where.expiresAt.gt,
          ) ?? null,
      ),
    },
  };
  const auth = betterAuth({
    baseURL: ORIGIN,
    secret: "test-secret-with-enough-length-to-be-accepted-1234567890",
    database: memoryAdapter(db),
    emailAndPassword: { enabled: true, autoSignIn: true },
    trustedOrigins: [ORIGIN],
    plugins: [assistantOauth(prisma as never, { resourceUrl: RESOURCE, webOrigin: ORIGIN })],
  });

  const call = (path: string, init: RequestInit & { cookie?: string } = {}) => {
    const { cookie, ...rest } = init;
    return auth.handler(
      new Request(`${ORIGIN}/api/auth${path}`, {
        ...rest,
        headers: { ...(cookie ? { cookie } : {}), ...(rest.headers as Record<string, string>) },
        redirect: "manual",
      }),
    );
  };
  const json = (path: string, body: unknown, cookie?: string) =>
    call(path, {
      method: "POST",
      cookie,
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify(body),
    });

  const signedUp = await auth.api.signUpEmail({
    body: { email: "ana@example.com", password: "a-long-test-password-1", name: "Ana" },
    asResponse: true,
  });
  const cookie = signedUp.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

  const registered = await read(
    await json("/oauth2/register", {
      client_name: "Fake Assistant",
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope: "althius:read offline_access",
    }),
  );

  const verifier = randomBytes(32).toString("base64url");
  const authorizeUrl = new URL(`${ORIGIN}/api/auth/oauth2/authorize`);
  for (const [key, value] of Object.entries({
    response_type: "code",
    client_id: registered.client_id,
    redirect_uri: REDIRECT,
    scope: "althius:read offline_access",
    state: "state-1",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: RESOURCE,
  })) {
    authorizeUrl.searchParams.set(key, value);
  }
  return { auth, db, prisma, call, json, cookie, registered, verifier, authorizeUrl };
}

type Body = Record<string, any>;
const read = async (response: Response) => (await response.json()) as Body;
const queryOf = (location: string) => new URL(location, ORIGIN).search.slice(1);

describe("an assistant connecting to a person's space", () => {
  it("goes from registration to an access token tied to the one space, and the server can find it", async () => {
    const { db, call, json, cookie, registered, verifier, authorizeUrl } = await harness([
      "space-1",
    ]);
    expect(registered.client_id).toBeTruthy();

    // 1. The request reaches the space step; with a single space there is nothing to choose.
    const authorize = await call(`/oauth2/authorize${authorizeUrl.search}`, { cookie });
    expect(authorize.status).toBe(302);
    const toSpace = authorize.headers.get("location") ?? "";
    expect(toSpace).toContain(`${ORIGIN}/connect/space?`);

    // 2. Continuing past it lands on the consent step.
    const next = await read(
      await json("/oauth2/continue", { postLogin: true, oauth_query: queryOf(toSpace) }, cookie),
    );
    expect(next.url).toContain(`${ORIGIN}/connect/consent?`);

    // 3. Allowing it sends the person back to the assistant with a code.
    const consent = await read(
      await json("/oauth2/consent", { accept: true, oauth_query: queryOf(next.url) }, cookie),
    );
    const back = new URL(consent.url);
    expect(`${back.origin}${back.pathname}`).toBe(REDIRECT);
    expect(back.searchParams.get("state")).toBe("state-1");
    const code = back.searchParams.get("code");
    expect(code).toBeTruthy();

    // 4. The code buys a token. Only a hash of it is kept, and it names the space the person had.
    const token = await read(
      await call("/oauth2/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: code ?? "",
          redirect_uri: REDIRECT,
          client_id: registered.client_id,
          code_verifier: verifier,
          resource: RESOURCE,
        }),
      }),
    );
    expect(token.access_token).toBeTruthy();
    expect(token.refresh_token).toBeTruthy();
    expect(JSON.stringify(db.oauthAccessToken)).not.toContain(token.access_token);
    const stored = (db.oauthAccessToken ?? []).find(
      (row) => row.token === hashAssistantToken(token.access_token),
    );
    expect(stored).toMatchObject({
      clientId: registered.client_id,
      referenceId: "space-1",
      resources: [RESOURCE],
    });
    expect(stored?.scopes).toEqual(expect.arrayContaining(["althius:read"]));
    expect(stored?.userId).toBeTruthy();
    // The consent is what lets the person see the assistant and withdraw it.
    expect(db.oauthConsent).toHaveLength(1);
    expect(db.oauthConsent?.[0]).toMatchObject({
      clientId: registered.client_id,
      referenceId: "space-1",
    });
  });

  it("refuses to authorize a person with several spaces who has not chosen one", async () => {
    const { call, json, cookie, authorizeUrl } = await harness(["space-1", "space-2"]);
    const authorize = await call(`/oauth2/authorize${authorizeUrl.search}`, { cookie });
    const toSpace = authorize.headers.get("location") ?? "";
    const next = await json(
      "/oauth2/continue",
      { postLogin: true, oauth_query: queryOf(toSpace) },
      cookie,
    );
    expect(next.status).toBeGreaterThanOrEqual(400);
  });

  it("ties the token to the space the person chose", async () => {
    const { db, prisma, call, json, cookie, registered, verifier, authorizeUrl } = await harness([
      "space-1",
      "space-2",
    ]);
    const userId = (db.user?.[0]?.id as string) ?? "";
    expect(await rememberAssistantSpace(prisma as never, userId, "space-2")).toBe(true);
    const authorize = await call(`/oauth2/authorize${authorizeUrl.search}`, { cookie });
    const toSpace = authorize.headers.get("location") ?? "";
    const next = await read(
      await json("/oauth2/continue", { postLogin: true, oauth_query: queryOf(toSpace) }, cookie),
    );
    const consent = await read(
      await json("/oauth2/consent", { accept: true, oauth_query: queryOf(next.url) }, cookie),
    );
    const code = new URL(consent.url).searchParams.get("code") ?? "";
    await call("/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: REDIRECT,
        client_id: registered.client_id,
        code_verifier: verifier,
        resource: RESOURCE,
      }),
    });
    expect(db.oauthAccessToken?.[0]).toMatchObject({ referenceId: "space-2" });
  });

  it("turns a denial into a refusal sent back to the assistant, with no token", async () => {
    const { db, call, json, cookie, authorizeUrl } = await harness(["space-1"]);
    const authorize = await call(`/oauth2/authorize${authorizeUrl.search}`, { cookie });
    const next = await read(
      await json(
        "/oauth2/continue",
        { postLogin: true, oauth_query: queryOf(authorize.headers.get("location") ?? "") },
        cookie,
      ),
    );
    const denied = await read(
      await json("/oauth2/consent", { accept: false, oauth_query: queryOf(next.url) }, cookie),
    );
    expect(new URL(denied.url).searchParams.get("error")).toBe("access_denied");
    expect(db.oauthAccessToken).toHaveLength(0);
    expect(db.oauthConsent).toHaveLength(0);
  });

  it("tells the assistant how to sign a person in", async () => {
    const { call } = await harness(["space-1"]);
    const metadata = await read(await call("/.well-known/oauth-authorization-server"));
    expect(metadata).toMatchObject({
      issuer: `${ORIGIN}/api/auth`,
      code_challenge_methods_supported: ["S256"],
    });
    expect(metadata.scopes_supported).toEqual(
      expect.arrayContaining(["althius:read", "offline_access"]),
    );
    expect(metadata.registration_endpoint).toContain("/oauth2/register");
  });
});
