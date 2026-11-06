import { type LimitHit, SEND_LIMITS } from "./sequence-queue.js";

const NOUN = {
  whatsapp: { account: "WhatsApp", what: "mensagens" },
  email: { account: "e-mail", what: "e-mails" },
  linkedin_invite: { account: "LinkedIn", what: "convites de conexão" },
  linkedin_message: { account: "LinkedIn", what: "mensagens do LinkedIn" },
} as const;

/** What the Orb tells the person when an account's limit held sends back, in words that name the account and the number. */
export function limitNoticeText(hit: LimitHit): string {
  const limits = SEND_LIMITS[hit.category];
  const noun = NOUN[hit.category];
  const amount = hit.scope === "day" ? limits.daily : (limits.weekly ?? limits.daily);
  const per = hit.scope === "day" ? "por dia" : "por semana";
  return `Aviso das sequências: o seu ${noun.account} chegou ao limite de ${amount} ${noun.what} ${per}. Os envios que passam disso foram remarcados para o próximo dia disponível, sem se acumular.`;
}

/** The same limit on the same day is told once: this is what makes a second telling a duplicate. */
export function limitNoticeNonce(userId: string, hit: LimitHit): string {
  return `sequence-limit:${userId}:${hit.category}:${hit.scope}:${hit.day}`;
}
