/**
 * Tabela de cadências por família de setor.
 * Estes números são valores iniciais baseados em práticas comuns de prospecção B2B, não dados medidos.
 */
import type {
  LinkedinKind,
  SequenceBranch,
  SequenceChannel,
  SequenceCondition,
} from "./sequences.js";

export type CadenceFamily =
  | "industria"
  | "logistica_comex"
  | "tecnologia"
  | "varejo_servicos"
  | "generico";

export interface CadenceStepPlan {
  channel: SequenceChannel;
  linkedinKind?: LinkedinKind;
  delayDays: number;
  purpose: string;
  condition?: SequenceCondition;
  branch?: SequenceBranch;
}

export interface CadencePlan {
  family: CadenceFamily;
  minSteps: number;
  steps: CadenceStepPlan[];
}

export const CADENCE_PLAYBOOKS: Record<
  CadenceFamily,
  { minSteps: number; steps: CadenceStepPlan[] }
> = {
  industria: {
    minSteps: 6,
    steps: [
      {
        channel: "linkedin",
        linkedinKind: "connection_note",
        delayDays: 0,
        purpose: "Opening question tied to account signal",
      },
      { channel: "email", delayDays: 2, purpose: "Insight or useful data" },
      { channel: "whatsapp", delayDays: 3, purpose: "Short social proof" },
      {
        channel: "linkedin",
        linkedinKind: "message",
        delayDays: 3,
        purpose: "New angle or question",
      },
      { channel: "email", delayDays: 4, purpose: "Value follow-up and relevant case" },
      { channel: "whatsapp", delayDays: 4, purpose: "Gentle reminder" },
      { channel: "email", delayDays: 5, purpose: "Polite break-up with no pressure" },
    ],
  },
  logistica_comex: {
    minSteps: 6,
    steps: [
      {
        channel: "linkedin",
        linkedinKind: "connection_note",
        delayDays: 0,
        purpose: "Opening question tied to account signal",
      },
      { channel: "email", delayDays: 2, purpose: "Insight or useful data" },
      { channel: "whatsapp", delayDays: 3, purpose: "Short social proof" },
      {
        channel: "linkedin",
        linkedinKind: "message",
        delayDays: 3,
        purpose: "New angle or question",
      },
      { channel: "email", delayDays: 4, purpose: "Value follow-up and relevant case" },
      { channel: "whatsapp", delayDays: 4, purpose: "Gentle reminder" },
      { channel: "email", delayDays: 5, purpose: "Polite break-up with no pressure" },
    ],
  },
  tecnologia: {
    minSteps: 5,
    steps: [
      { channel: "email", delayDays: 0, purpose: "Opening question tied to account signal" },
      {
        channel: "linkedin",
        linkedinKind: "connection_note",
        delayDays: 1,
        purpose: "Insight or useful data",
      },
      { channel: "linkedin", linkedinKind: "message", delayDays: 3, purpose: "Short social proof" },
      { channel: "email", delayDays: 4, purpose: "New angle or question" },
      { channel: "whatsapp", delayDays: 4, purpose: "Gentle reminder" },
      { channel: "email", delayDays: 5, purpose: "Polite break-up with no pressure" },
    ],
  },
  varejo_servicos: {
    minSteps: 4,
    steps: [
      { channel: "whatsapp", delayDays: 0, purpose: "Opening question tied to account signal" },
      { channel: "whatsapp", delayDays: 2, purpose: "Insight or useful data" },
      { channel: "email", delayDays: 3, purpose: "Short social proof" },
      { channel: "whatsapp", delayDays: 3, purpose: "New angle or gentle reminder" },
      { channel: "email", delayDays: 4, purpose: "Polite break-up with no pressure" },
    ],
  },
  generico: {
    minSteps: 5,
    steps: [
      {
        channel: "linkedin",
        linkedinKind: "connection_note",
        delayDays: 0,
        purpose: "Opening question tied to account signal",
      },
      { channel: "email", delayDays: 2, purpose: "Insight or useful data" },
      { channel: "whatsapp", delayDays: 3, purpose: "Short social proof" },
      {
        channel: "linkedin",
        linkedinKind: "message",
        delayDays: 3,
        purpose: "New angle or question",
      },
      { channel: "email", delayDays: 4, purpose: "Gentle reminder" },
      { channel: "whatsapp", delayDays: 5, purpose: "Polite break-up with no pressure" },
    ],
  },
};

function normalizeText(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

const FAMILY_PATTERNS: Array<{
  family: CadenceFamily;
  match: (normalized: string) => boolean;
}> = [
  {
    family: "industria",
    match: (text) =>
      [
        "industria",
        "manufatur",
        "metalurg",
        "quimic",
        "embalagem",
        "plastic",
        "autopeca",
        "alimento",
        "bebida",
        "textil",
        "papel",
      ].some((term) => text.includes(term)),
  },
  {
    family: "logistica_comex",
    match: (text) =>
      [
        "logistic",
        "transport",
        "importa",
        "exporta",
        "comercio exterior",
        "comex",
        "armazen",
        "agro",
        "agricol",
        "porto",
      ].some((term) => text.includes(term)),
  },
  {
    family: "tecnologia",
    match: (text) =>
      /\bti\b/i.test(text) ||
      ["software", "saas", "tecnologia", "sistema", "startup", "digital", "dados"].some((term) =>
        text.includes(term),
      ),
  },
  {
    family: "varejo_servicos",
    match: (text) =>
      [
        "varejo",
        "loja",
        "restaurante",
        "clinica",
        "odonto",
        "estetica",
        "academia",
        "salao",
        "servicos",
        "comercio",
      ].some((term) => text.includes(term)),
  },
];

/** The family of an account, from its segment and name; "generico" when nothing is recognized. */
export function cadenceFamilyOf(input: {
  segment?: string | null;
  name?: string | null;
}): CadenceFamily {
  const text = [input.segment, input.name].filter(Boolean).join(" ");
  if (!text.trim()) return "generico";
  const normalized = normalizeText(text);
  for (const { family, match } of FAMILY_PATTERNS) {
    if (match(normalized)) {
      return family;
    }
  }
  return "generico";
}

/**
 * The cadence for an account. A channel the person cannot use (no connected account, or no way to reach the
 * contact) is replaced by the next usable one, keeping the spacing; with one usable channel the spacing is
 * widened by 1 business day per step so it does not read as spam. Never fewer than `minSteps`.
 */
export function cadenceFor(input: {
  segment?: string | null;
  name?: string | null;
  usable: { email: boolean; whatsapp: boolean; linkedin: boolean };
}): CadencePlan {
  const family = cadenceFamilyOf(input);
  const playbook = CADENCE_PLAYBOOKS[family];
  const { email, whatsapp, linkedin } = input.usable;

  // Se nenhum canal for utilizável, devolve o plano padrão
  const anyUsable = email || whatsapp || linkedin;
  if (!anyUsable) {
    return {
      family,
      minSteps: playbook.minSteps,
      steps: playbook.steps.map((s) => ({ ...s })),
    };
  }

  const usableChannels: SequenceChannel[] = [];
  if (whatsapp) usableChannels.push("whatsapp");
  if (email) usableChannels.push("email");
  if (linkedin) usableChannels.push("linkedin");

  const singleChannel = usableChannels.length === 1;

  const steps: CadenceStepPlan[] = [];
  for (let i = 0; i < playbook.steps.length; i++) {
    const original = playbook.steps[i]!;
    const isChannelUsable =
      original.channel === "linkedin"
        ? linkedin
        : original.channel === "whatsapp"
          ? whatsapp
          : email;

    let channel: SequenceChannel = original.channel;
    let linkedinKind: LinkedinKind | undefined = original.linkedinKind;

    if (!isChannelUsable) {
      const prevChannel = i > 0 ? steps[i - 1]?.channel : undefined;
      const preferred = usableChannels.find((ch) => ch !== prevChannel) ?? usableChannels[0]!;
      channel = preferred;
      linkedinKind = channel === "linkedin" ? "message" : undefined;
    }

    const delayDays = singleChannel && i > 0 ? original.delayDays + 1 : original.delayDays;
    const prevHadInvite = steps.some(
      (s) =>
        s.channel === "linkedin" &&
        (s.linkedinKind === "connection" || s.linkedinKind === "connection_note"),
    );
    const branchMeta: { condition?: SequenceCondition; branch?: SequenceBranch } =
      prevHadInvite && i >= 2
        ? channel === "linkedin" && linkedinKind === "message"
          ? { condition: "connection_accepted", branch: "yes" }
          : { condition: "connection_accepted", branch: "no" }
        : !prevHadInvite && !singleChannel && i >= 2
          ? i % 2 === 0
            ? { condition: "replied", branch: "yes" }
            : { condition: "replied", branch: "no" }
          : {};

    steps.push({
      channel,
      ...(linkedinKind ? { linkedinKind } : {}),
      delayDays,
      purpose: original.purpose,
      ...branchMeta,
    });
  }

  return {
    family,
    minSteps: playbook.minSteps,
    steps,
  };
}
