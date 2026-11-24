import type { DecisionProvider, DecisionResult } from "@althius/adapter-kit";
import type { MessageBlock } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { resolveCallRouterMode, routeCallMessage } from "./call-router.js";

const textBlocks = (text: string): MessageBlock[] => [{ kind: "text", text }];

describe("resolveCallRouterMode", () => {
  it("defaults to laya when ALTHIUS_LAYA_URL is set, otherwise rules", () => {
    expect(resolveCallRouterMode({})).toBe("rules");
    expect(resolveCallRouterMode({ ALTHIUS_LAYA_URL: "http://decide:8000/v1/systemone" })).toBe(
      "laya",
    );
  });

  it("honors explicit CALL_ROUTER values", () => {
    expect(
      resolveCallRouterMode({
        CALL_ROUTER: "rules",
        ALTHIUS_LAYA_URL: "http://decide:8000/v1/systemone",
      }),
    ).toBe("rules");
    expect(
      resolveCallRouterMode({
        CALL_ROUTER: "off",
        ALTHIUS_LAYA_URL: "http://decide:8000/v1/systemone",
      }),
    ).toBe("off");
    expect(resolveCallRouterMode({ CALL_ROUTER: "laya" })).toBe("laya");
  });
});

describe("routeCallMessage", () => {
  const layaEnv = {
    CALL_ROUTER: "laya",
    ALTHIUS_LAYA_URL: "http://decide:8000/v1/systemone",
  };

  it("routes simple conversation via Laya when confident", async () => {
    const provider: DecisionProvider = {
      decide: vi.fn(
        async (): Promise<DecisionResult> => ({
          model: "convaiinnovations/laya-multilingual",
          answers: { route: { type: "choice", choice: "simple", confidence: 0.92 } },
        }),
      ),
    };

    const result = await routeCallMessage(textBlocks("O que é um ICP?"), {
      env: layaEnv,
      provider,
    });
    expect(result).toMatchObject({
      decision: "simple",
      source: "laya",
      reason: "laya",
      confidence: 0.92,
    });
    expect(provider.decide).toHaveBeenCalledOnce();
  });

  it("routes action requests via Laya when confident", async () => {
    const provider: DecisionProvider = {
      decide: vi.fn(
        async (): Promise<DecisionResult> => ({
          model: "convaiinnovations/laya-multilingual",
          answers: { route: { type: "choice", choice: "action", confidence: 0.87 } },
        }),
      ),
    };

    const result = await routeCallMessage(
      textBlocks("Envie um e-mail para a Maria confirmando amanhã"),
      { env: layaEnv, provider },
    );
    expect(result).toMatchObject({
      decision: "action",
      source: "laya",
      reason: "laya",
      confidence: 0.87,
    });
  });

  it("falls back to isQuickMessage when Laya fails", async () => {
    const provider: DecisionProvider = {
      decide: vi.fn(async () => {
        throw new Error("connection refused");
      }),
    };

    await expect(
      routeCallMessage(textBlocks("Tudo bem por aí?"), { env: layaEnv, provider }),
    ).resolves.toMatchObject({
      decision: "simple",
      source: "rules",
      reason: "laya_error",
    });

    await expect(
      routeCallMessage(textBlocks("Busca 10 empresas de logística em São Paulo"), {
        env: layaEnv,
        provider,
      }),
    ).resolves.toMatchObject({
      decision: "action",
      source: "rules",
      reason: "laya_error",
    });
  });

  it("falls back to isQuickMessage when Laya times out", async () => {
    const provider: DecisionProvider = {
      decide: vi.fn(
        async (_req, ctx): Promise<DecisionResult> =>
          new Promise<DecisionResult>((_resolve, reject) => {
            ctx.signal.addEventListener("abort", () => reject(new Error("aborted")));
          }),
      ),
    };

    const result = await routeCallMessage(textBlocks("Agenda uma reunião com o Pedro amanhã"), {
      env: layaEnv,
      provider,
      timeoutMs: 25,
    });
    expect(result).toMatchObject({
      decision: "action",
      source: "rules",
      reason: "laya_timeout",
    });
  });

  it("falls back to isQuickMessage when Laya abstains (low or missing confidence)", async () => {
    const lowConfidence: DecisionProvider = {
      decide: vi.fn(
        async (): Promise<DecisionResult> => ({
          model: "convaiinnovations/laya-multilingual",
          answers: { route: { type: "choice", choice: "simple", confidence: 0.35 } },
        }),
      ),
    };
    await expect(
      routeCallMessage(textBlocks("Agenda uma reunião amanhã às 14h"), {
        env: layaEnv,
        provider: lowConfidence,
      }),
    ).resolves.toMatchObject({
      decision: "action",
      source: "rules",
      reason: "laya_abstained",
      confidence: 0.35,
    });

    const missingConfidence: DecisionProvider = {
      decide: vi.fn(
        async (): Promise<DecisionResult> => ({
          model: "convaiinnovations/laya-multilingual",
          answers: { route: { type: "choice", choice: "action" } },
        }),
      ),
    };
    await expect(
      routeCallMessage(textBlocks("Bom dia!"), { env: layaEnv, provider: missingConfidence }),
    ).resolves.toMatchObject({
      decision: "simple",
      source: "rules",
      reason: "laya_abstained",
    });
  });

  it("supports CALL_ROUTER=rules and CALL_ROUTER=off without contacting Laya", async () => {
    const provider: DecisionProvider = { decide: vi.fn() };

    await expect(
      routeCallMessage(textBlocks("Manda uma mensagem pro João"), {
        env: { CALL_ROUTER: "rules" },
        provider,
      }),
    ).resolves.toMatchObject({ decision: "action", source: "rules", reason: "rules" });

    await expect(
      routeCallMessage(textBlocks("Manda uma mensagem pro João"), {
        env: { CALL_ROUTER: "off" },
        provider,
      }),
    ).resolves.toMatchObject({ decision: "action", source: "off", reason: "off" });

    expect(provider.decide).not.toHaveBeenCalled();
  });

  it("routes non-text attachments straight to action without calling Laya", async () => {
    const provider: DecisionProvider = { decide: vi.fn() };
    const result = await routeCallMessage(
      [{ kind: "file", artifactId: "a1", mimeType: "text/plain", name: "leads.csv", size: 42 }],
      { env: layaEnv, provider },
    );
    expect(result).toMatchObject({ decision: "action", source: "rules", reason: "non_text" });
    expect(provider.decide).not.toHaveBeenCalled();
  });
});
