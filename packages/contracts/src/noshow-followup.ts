import type { CreateSequenceInput, SequenceChannel, SequenceStepInput } from "./sequences.js";
import { CreateSequenceInput as CreateSequenceSchema } from "./sequences.js";

/** Prefix that identifies automatic NoShow recovery sequences for idempotency. */
export const NO_SHOW_SEQUENCE_PREFIX = "Follow-up NoShow —";

export interface NoShowContactHint {
  id?: string | null | undefined;
  name?: string | null | undefined;
  email?: string | null | undefined;
  phone?: string | null | undefined;
  linkedinUrl?: string | null | undefined;
}

export interface NoShowFollowUpInput {
  accountId: string;
  accountName: string;
  contact?: NoShowContactHint | null | undefined;
}

function firstNameOf(fullName?: string | null): string {
  const trimmed = fullName?.trim();
  if (!trimmed) return "";
  return trimmed.split(/\s+/)[0] ?? "";
}

function pickChannels(contact?: NoShowContactHint | null): {
  primary: SequenceChannel;
  secondary: SequenceChannel;
} {
  const hasPhone = Boolean(contact?.phone?.trim());
  const hasEmail = Boolean(contact?.email?.trim());
  const hasLinkedin = Boolean(contact?.linkedinUrl?.trim());

  if (hasPhone && hasEmail) return { primary: "whatsapp", secondary: "email" };
  if (hasPhone && hasLinkedin) return { primary: "whatsapp", secondary: "linkedin" };
  if (hasPhone) return { primary: "whatsapp", secondary: "whatsapp" };
  if (hasEmail && hasLinkedin) return { primary: "email", secondary: "linkedin" };
  if (hasLinkedin) return { primary: "linkedin", secondary: "linkedin" };
  return { primary: "email", secondary: "email" };
}

/**
 * Builds a 3-step NoShow follow-up cadence (D+0, D+2, D+5) with `replied` yes/no branching.
 * Always created as `proposed` so a human reviews and approves before anything is sent.
 */
export function buildNoShowFollowUpInput(input: NoShowFollowUpInput): CreateSequenceInput {
  const company = input.accountName.trim() || "sua empresa";
  const firstName = firstNameOf(input.contact?.name);
  const greeting = firstName ? `Olá ${firstName},` : "Olá,";
  const contactId = input.contact?.id?.trim() || undefined;
  const { primary, secondary } = pickChannels(input.contact);

  const step1: SequenceStepInput = {
    channel: primary,
    delayDays: 0,
    ...(contactId ? { contactId } : {}),
    title: "Check-in pós-NoShow (D+0)",
    ...(primary === "email" ? { subject: `Desencontro hoje — ${company}` } : {}),
    body: `${greeting} ficamos na sala aguardando nossa conversa sobre a ${company}, mas imagino que tenha surgido algum imprevisto. Faz sentido reagendarmos um papo rápido de 15 min amanhã ou na quinta?`,
  };

  const step2: SequenceStepInput = {
    channel: secondary,
    delayDays: 2,
    ...(contactId ? { contactId } : {}),
    title: "Sugestão de novos horários (D+2)",
    condition: "replied",
    branch: "no",
    ...(secondary === "email" ? { subject: `Reagendar conversa rápida — ${company}` } : {}),
    body: `${greeting} passando rapidinho para facilitar: tenho janelas livres amanhã pela manhã ou à tarde para retomarmos o papo sobre a ${company}. Qual horário funciona melhor para você?`,
  };

  const step3: SequenceStepInput = {
    channel: primary,
    delayDays: 5,
    ...(contactId ? { contactId } : {}),
    title: "Encerramento elegante (D+5)",
    condition: "replied",
    branch: "no",
    ...(primary === "email" ? { subject: `Deixo a porta aberta — ${company}` } : {}),
    body: `${greeting} sei que a rotina aperta — vou pausar por aqui para não encher sua caixa. Se quiser retomar a conversa sobre a ${company} mais adiante, é só responder esta mensagem que combinamos na hora.`,
  };

  const rawName = `${NO_SHOW_SEQUENCE_PREFIX} ${company}`.slice(0, 120);

  return CreateSequenceSchema.parse({
    accountId: input.accountId,
    name: rawName,
    steps: [step1, step2, step3],
  });
}
