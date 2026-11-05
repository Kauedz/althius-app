import { describe, expect, it } from "vitest";
import { autoReplyHints, probeTimings } from "./signal-probes.js";

const sentAt = "2026-11-04T12:00:00.000Z";
const at = (seconds: number) => new Date(Date.parse(sentAt) + seconds * 1000).toISOString();
const message = "Oi! Vocês têm o modelo X200 em estoque? Qual o prazo de entrega para Campinas?";

describe("telling a bot from a person in the replies", () => {
  it("marks an instant menu as automatic", () => {
    const [hint] = autoReplyHints({
      sentAt,
      message,
      replies: [{ at: at(2), text: "Olá! Digite 1 para Vendas ou 2 para Suporte." }],
    });
    expect(hint).toEqual({
      secondsAfter: 2,
      likelyAutomatic: true,
      reasons: expect.arrayContaining(["instant", "menu", "generic"]),
    });
  });

  it("marks a numbered menu and an auto-responder that says what it is", () => {
    const hints = autoReplyHints({
      sentAt,
      message,
      replies: [
        { at: at(600), text: "Escolha:\n1 - Comprar\n2 - Trocas" },
        { at: at(900), text: "Sou a assistente virtual da Loja X e já vou te ajudar!" },
      ],
    });
    expect(hints.map((hint) => hint.likelyAutomatic)).toEqual([true, true]);
    expect(hints[0]?.reasons).toContain("menu");
    expect(hints[1]?.reasons).toContain("canned");
  });

  it("marks the same text sent twice as a template", () => {
    const text = "Recebemos sua mensagem, retornaremos em breve.";
    const hints = autoReplyHints({
      sentAt,
      message,
      replies: [
        { at: at(120), text },
        { at: at(4000), text },
      ],
    });
    expect(hints.every((hint) => hint.reasons.includes("repeated") && hint.likelyAutomatic)).toBe(
      true,
    );
  });

  it("leaves a late person alone, even with a stock greeting or a generic answer", () => {
    const hints = autoReplyHints({
      sentAt,
      message,
      replies: [
        { at: at(3600), text: "Oi, tudo bem? Como posso ajudar?" },
        { at: at(3700), text: "Temos o modelo X200 sim, entrega em Campinas em 2 dias." },
      ],
    });
    expect(hints[0]).toMatchObject({ likelyAutomatic: false });
    expect(hints[0]?.reasons).toEqual(expect.arrayContaining(["canned", "generic"]));
    expect(hints[1]).toEqual({ secondsAfter: 3700, likelyAutomatic: false, reasons: [] });
  });
});

describe("timing the first bot and the first person", () => {
  it("measures each from the send, apart", () => {
    const replies = [
      { at: at(3), text: "menu" },
      { at: at(7800), text: "humano" },
    ];
    expect(probeTimings(sentAt, replies, new Set([0]))).toEqual({
      firstAutoReplySeconds: 3,
      firstHumanReplySeconds: 7800,
    });
    expect(probeTimings(sentAt, replies, new Set())).toEqual({
      firstAutoReplySeconds: null,
      firstHumanReplySeconds: 3,
    });
  });

  it("has nothing to measure without a send or replies", () => {
    expect(probeTimings(null, [], new Set())).toEqual({
      firstAutoReplySeconds: null,
      firstHumanReplySeconds: null,
    });
  });
});
