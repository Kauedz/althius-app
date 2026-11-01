import { describe, expect, it, vi } from "vitest";
import { createUnipileClient } from "./client.js";
import { readResponse } from "./common.js";
import { v2 } from "./contract.js";
import {
  classifyProviderError,
  failureKind,
  UnipileChatRequestError,
  UnipileUnreadableResponse,
} from "./errors.js";

const KEY = "test-key-123";
const BASE = "https://api.unipile.test";

function respond(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return vi.fn(
    async () =>
      new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers }),
  );
}

const client = (fetchMock: typeof fetch) =>
  createUnipileClient({ baseUrl: `${BASE}/`, apiKey: KEY, fetch: fetchMock });

describe("the Unipile client", () => {
  it("sends the key in X-API-KEY and the body as JSON", async () => {
    const fetchMock = respond({ id: "e-1" });
    await client(fetchMock as never).json("/v2/acc-1/emails/send", {
      method: "POST",
      json: { subject: "Hi" },
      query: { limit: 3, skipped: undefined },
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/v2/acc-1/emails/send?limit=3`);
    const headers = init.headers as Record<string, string>;
    expect(headers["X-API-KEY"]).toBe(KEY);
    expect(headers["content-type"]).toBe("application/json");
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ subject: "Hi" }));
  });

  it("never leaks the key in an error", async () => {
    const failing = respond({ detail: `bad key ${KEY}` }, 401);
    const error = await client(failing as never)
      .request("/v2/accounts/")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(UnipileChatRequestError);
    expect(JSON.stringify(error)).not.toContain(KEY);
    expect(String((error as Error).message)).not.toContain(KEY);
    expect((error as UnipileChatRequestError).reason).not.toContain(KEY);
  });

  it("tells a definite refusal from an uncertain failure", async () => {
    const statuses = [400, 401, 404, 422];
    for (const status of statuses) {
      const error = await client(respond({}, status) as never)
        .request("/x")
        .catch((caught: unknown) => caught);
      expect(failureKind(error)).toBe("definite_refusal");
    }
    for (const status of [408, 429, 500, 503]) {
      const error = await client(respond({}, status) as never)
        .request("/x")
        .catch((caught: unknown) => caught);
      expect(failureKind(error)).toBe("uncertain");
    }
    const offline = createUnipileClient({
      baseUrl: BASE,
      apiKey: KEY,
      fetch: vi.fn(async () => {
        throw new TypeError("fetch failed");
      }) as never,
    });
    expect(failureKind(await offline.request("/x").catch((caught: unknown) => caught))).toBe(
      "uncertain",
    );
  });

  it("reads Retry-After from a refusal", async () => {
    const error = (await client(respond({}, 429, { "retry-after": "12" }) as never)
      .request("/x")
      .catch((caught: unknown) => caught)) as UnipileChatRequestError;
    expect(error.retryAfterSeconds).toBe(12);
  });

  it("reads a response with its schema or says it is unreadable", async () => {
    const ok = await client(respond({ id: "e-1", message_id: "m-1" }) as never).json(
      "/x",
      undefined,
      v2.sendEmail.response,
    );
    expect(ok).toEqual({ id: "e-1", message_id: "m-1" });
    const unreadable = await client(respond({ nothing: true }) as never)
      .json("/x", undefined, v2.sendEmail.response)
      .catch((caught: unknown) => caught);
    expect(unreadable).toBeInstanceOf(UnipileUnreadableResponse);
    expect(failureKind(unreadable)).toBe("uncertain");
    const notJson = await client(respond("<html>") as never)
      .json("/x")
      .catch((caught: unknown) => caught);
    expect(notJson).toBeInstanceOf(UnipileUnreadableResponse);
  });

  it("downloads a file of another origin without the key, and its own with it", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } }),
    );
    const c = client(fetchMock as never);
    await c.bytes("https://cdn.elsewhere.test/a.png");
    const [, other] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.stringify(other.headers)).not.toContain("X-API-KEY");
    const own = await c.bytes(`${BASE}/v2/acc-1/emails/e-1/attachments/a-1`);
    const [, ownInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect((ownInit.headers as Record<string, string>)["X-API-KEY"]).toBe(KEY);
    expect(own.contentType).toBe("image/png");
    expect([...own.bytes]).toEqual([1, 2, 3]);
  });
});

describe("the provider's reason", () => {
  it.each([
    [402, "", "insufficient_credits"],
    [422, "already invited", "invite_already_pending"],
    [422, "note too long", "invite_note_too_long"],
    [403, "needs a premium subscription", "subscription_required"],
    [422, "not connected to this user", "not_connected"],
    [404, "user not found", "recipient_not_found"],
    [429, "daily limit", "provider_limit_reached"],
    [400, "mystery", "http_400"],
  ])("classifies %s %j as %s", (status, body, reason) => {
    expect(classifyProviderError(status, body)).toBe(reason);
  });
});

describe("the v2 contract", () => {
  it("accepts a new auth link or a reconnection, never both nor neither", () => {
    const base = {
      expires_on: "2026-11-02T00:00:00.000Z",
      redirect_uri: "https://app.example/back",
      state: "attempt-1",
    };
    expect(v2.createAuthLink.request.safeParse({ ...base, providers: ["WHATSAPP"] }).success).toBe(
      true,
    );
    expect(v2.createAuthLink.request.safeParse({ ...base, account_id: "a" }).success).toBe(true);
    expect(v2.createAuthLink.request.safeParse(base).success).toBe(false);
    expect(
      v2.createAuthLink.request.safeParse({ ...base, providers: ["WHATSAPP"], account_id: "a" })
        .success,
    ).toBe(false);
  });

  it("finds the auth link at the top or under data, https only", () => {
    expect(readResponse(v2.createAuthLink.response, { link: "https://hosted.test/x" })).toEqual({
      link: "https://hosted.test/x",
    });
    expect(
      readResponse(v2.createAuthLink.response, { data: { link: "https://hosted.test/y" } }),
    ).toEqual({ link: "https://hosted.test/y" });
    expect(() =>
      readResponse(v2.createAuthLink.response, { link: "http://insecure.test" }),
    ).toThrow(UnipileUnreadableResponse);
  });

  it("reads the ids of a chat send whichever field carries them", () => {
    expect(readResponse(v2.startChat.response, { chat_id: "c", message_id: "m" })).toEqual({
      chat_id: "c",
      message_id: "m",
      id: null,
    });
    expect(readResponse(v2.startChat.response, { id: 42 })).toEqual({
      chat_id: null,
      message_id: null,
      id: "42",
    });
    expect(() => readResponse(v2.startChat.response, {})).toThrow(UnipileUnreadableResponse);
  });

  it("reads an invitation id under any of its names", () => {
    for (const body of [{ id: "i" }, { invitation_id: "i" }, { relation_request_id: "i" }]) {
      expect(readResponse(v2.inviteLinkedIn.response, body)).toEqual({ id: "i" });
    }
  });
});
