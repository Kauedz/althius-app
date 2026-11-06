import { describe, expect, it } from "vitest";
import { limitNoticeNonce, limitNoticeText } from "./sequence-limit-notice.js";

describe("limitNoticeText", () => {
  it("says which account hit which limit, how much it is, and that the rest was moved", () => {
    expect(limitNoticeText({ category: "whatsapp", scope: "day", day: "2026-11-09" })).toBe(
      "Aviso das sequências: o seu WhatsApp chegou ao limite de 30 mensagens por dia. Os envios que passam disso foram remarcados para o próximo dia disponível, sem se acumular.",
    );
    expect(limitNoticeText({ category: "linkedin_invite", scope: "week", day: "2026-11-09" })).toBe(
      "Aviso das sequências: o seu LinkedIn chegou ao limite de 100 convites de conexão por semana. Os envios que passam disso foram remarcados para o próximo dia disponível, sem se acumular.",
    );
    expect(limitNoticeText({ category: "email", scope: "day", day: "2026-11-09" })).toContain(
      "100 e-mails por dia",
    );
    expect(
      limitNoticeText({ category: "linkedin_message", scope: "day", day: "2026-11-09" }),
    ).toContain("40 mensagens do LinkedIn por dia");
  });
});

describe("limitNoticeNonce", () => {
  it("is the same for the same limit on the same day and different for another", () => {
    const hit = { category: "whatsapp" as const, scope: "day" as const, day: "2026-11-09" };
    expect(limitNoticeNonce("u1", hit)).toBe(limitNoticeNonce("u1", hit));
    expect(limitNoticeNonce("u1", hit)).not.toBe(limitNoticeNonce("u2", hit));
    expect(limitNoticeNonce("u1", hit)).not.toBe(
      limitNoticeNonce("u1", { ...hit, day: "2026-11-10" }),
    );
    expect(limitNoticeNonce("u1", hit)).not.toBe(limitNoticeNonce("u1", { ...hit, scope: "week" }));
  });
});
