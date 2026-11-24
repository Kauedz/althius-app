import type { AdapterContext, AutoReviewRequest } from "@althius/adapter-kit";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYA_MODEL,
  DEFAULT_LAYA_URL,
  isAutoReviewCheckerConfigured,
  resolveAutoReviewChecker,
} from "./auto-review.js";
import { createAutoReviewProvider } from "./auto-review-factory.js";

const context: AdapterContext = {
  operationId: "auto-review",
  traceId: "auto-review",
  spaceId: "space",
  userId: "user",
  signal: new AbortController().signal,
};

const request: AutoReviewRequest = {
  toolName: "gmail_send_email",
  connectorKind: "gmail",
  args: { to: "a@b.test" },
  userTask: "Draft a reply",
  botDescription: "Mail bot",
  matchingRules: [],
};

describe("Laya as the approval model", () => {
  it("is the checker when ALTHIUS_AUTO_REVIEW_PROVIDER=laya, and counts as set up once its address is", () => {
    const env = { ALTHIUS_AUTO_REVIEW_PROVIDER: "laya" } as NodeJS.ProcessEnv;
    expect(resolveAutoReviewChecker(env)).toEqual({ provider: "laya", model: DEFAULT_LAYA_MODEL });
    expect(isAutoReviewCheckerConfigured({ env })).toBe(false);
    expect(
      isAutoReviewCheckerConfigured({ env: { ...env, ALTHIUS_LAYA_URL: DEFAULT_LAYA_URL } }),
    ).toBe(true);
  });

  it("asks the server the way laya-serve is asked, with no key when it needs none", async () => {
    expect(DEFAULT_LAYA_URL).toBe("http://127.0.0.1:8000/v1/systemone");
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock: typeof fetch = async (url, init) => {
      seen.push({ url: String(url), init });
      return new Response(
        JSON.stringify({
          model: DEFAULT_LAYA_MODEL,
          answers: { decision: { type: "choice", choice: "pass", confidence: 0.93 } },
        }),
        { headers: { "Content-Type": "application/json" } },
      );
    };
    const provider = createAutoReviewProvider("laya", {
      env: { ALTHIUS_LAYA_URL: "http://voice-decide:8000/v1/systemone" } as NodeJS.ProcessEnv,
      fetch: fetchMock,
    });
    await expect(provider.review(request, context)).resolves.toMatchObject({ decision: "pass" });
    expect(seen[0]?.url).toBe("http://voice-decide:8000/v1/systemone");
    const headers = seen[0]?.init?.headers as Record<string, string>;
    expect(headers).not.toHaveProperty("Authorization");
  });

  it("sends a key only when the operator set one", async () => {
    const seen: RequestInit[] = [];
    const fetchMock: typeof fetch = async (_url, init) => {
      seen.push(init ?? {});
      return new Response(
        JSON.stringify({
          answers: { decision: { type: "choice", choice: "ask", confidence: 0.9 } },
        }),
        { headers: { "Content-Type": "application/json" } },
      );
    };
    const provider = createAutoReviewProvider("laya", {
      env: { ALTHIUS_LAYA_API_KEY: "gateway-key" } as NodeJS.ProcessEnv,
      fetch: fetchMock,
    });
    await provider.review(request, context);
    expect((seen[0]?.headers as Record<string, string> | undefined)?.Authorization).toBe(
      "Bearer gateway-key",
    );
  });
});
