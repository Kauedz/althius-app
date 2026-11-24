import type {
  SequenceBranch,
  SequenceChannel,
  SequenceCondition,
  SequenceStepInput,
} from "./sequences.js";

export const SEQUENCE_PERSONAS = ["decision_maker", "champion", "influencer", "other"] as const;
export type SequencePersona = (typeof SEQUENCE_PERSONAS)[number];

/**
 * Cadence complexity tiers directly matching "Fluxo de Cadência Inbound ou Ou" in "Antes de Vender Desenhe.xlsx":
 * - simples: small companies / easy-access roles, 10-day cutoff ("dar perdido no dia 10").
 * - media: mid-size companies / medium-access roles + LinkedIn, 12-day cutoff ("dar perdido no dia 12").
 * - complexa: enterprise / hard-access roles + LinkedIn like/message + influencer touch, 21-day cutoff.
 */
export const CADENCE_TIERS = ["simples", "media", "complexa"] as const;
export type CadenceTier = (typeof CADENCE_TIERS)[number];

export const CADENCE_TIER_CUTOFF_DAYS: Record<CadenceTier, number> = {
  simples: 10,
  media: 12,
  complexa: 21,
};

/** Sales frameworks from the "Frameworks de Vendas" sheet of the methodology spreadsheet. */
export const SALES_FRAMEWORKS = ["GPCT", "SPIN", "BANT", "BANT_DISCOVERY"] as const;
export type SalesFramework = (typeof SALES_FRAMEWORKS)[number];

export interface PersonaFrameworkSpec {
  persona: SequencePersona;
  framework: SalesFramework;
  label: string;
  angle: string;
  openingCta: string;
  replyYesNextStep: string;
}

export const PERSONA_FRAMEWORKS: Record<SequencePersona, PersonaFrameworkSpec> = {
  decision_maker: {
    persona: "decision_maker",
    framework: "GPCT",
    label: "GPCT (Goals, Plans, Challenges, Timeline)",
    angle: "metas executivas, impacto em receita/margem, risco de manter o status quo e prazo",
    openingCta:
      "Faz sentido avaliarmos em 15 minutos como isso impacta suas metas deste trimestre?",
    replyYesNextStep:
      "Validar meta executiva (Goals), plano atual (Plans) e prazo (Timeline) e agendar diagnóstico com o decisor.",
  },
  champion: {
    persona: "champion",
    framework: "SPIN",
    label: "SPIN Selling (Situação, Problema, Implicação, Necessidade de Solução)",
    angle: "gargalos operacionais do dia a dia, esforço manual do time e métricas de entrega",
    openingCta:
      "Como o seu time tem lidado hoje com esse gargalo e quanto tempo operacional isso consome por semana?",
    replyYesNextStep:
      "Aprofundar implicação operacional (SPIN), mapear métricas de sucesso e construir business case interno com o Champion.",
  },
  influencer: {
    persona: "influencer",
    framework: "BANT",
    label: "BANT (Budget, Authority, Need, Timeline)",
    angle:
      "aderência técnica, redução de risco na implementação, requisitos e alinhamento com decisores",
    openingCta:
      "Quais critérios técnicos ou de processo você costuma validar primeiro antes de recomendar uma solução ao comitê?",
    replyYesNextStep:
      "Enviar documentação técnica/comparativo, validar critérios (Need/Authority) e alinhar apresentação conjunta ao decisor.",
  },
  other: {
    persona: "other",
    framework: "BANT_DISCOVERY",
    label: "Descoberta Consultiva (BANT)",
    angle: "entendimento de contexto e direcionamento para a pessoa responsável pelo tema",
    openingCta:
      "Você é a pessoa certa para falarmos sobre isso ou poderia indicar quem lidera essa frente hoje?",
    replyYesNextStep:
      "Agradecer o direcionamento, registrar o contato indicado no comitê e iniciar a cadência da persona correta.",
  },
};

export interface IcpCadenceContext {
  segment?: string | null;
  companySize?: "mei" | "me" | "epp" | "demais" | null;
  complexity?: CadenceTier | null;
  pains?: string[];
  valueProposition?: string | null;
  objectives?: string[];
  productName?: string | null;
}

export interface GeneratedSequenceStep extends SequenceStepInput {
  /** Alternative copy variations tailored to the same persona + ICP context. */
  variations: string[];
  /** Semantic role of this touch in the cadence tree. */
  touchKind:
    | "opening"
    | "follow_up"
    | "linkedin_engagement"
    | "linkedin_message"
    | "influencer_touch"
    | "replied_yes_next"
    | "replied_no_cutoff";
}

export interface GeneratedPersonaSequence {
  name: string;
  persona: SequencePersona;
  framework: SalesFramework;
  frameworkLabel: string;
  tier: CadenceTier;
  cutoffDays: number;
  cutoffRule: string;
  steps: GeneratedSequenceStep[];
}

export function selectCadenceTier(input: {
  persona: SequencePersona;
  icp: IcpCadenceContext;
}): CadenceTier {
  if (input.icp.complexity) return input.icp.complexity;
  if (input.icp.companySize === "demais") return "complexa";
  if (input.icp.companySize === "epp") {
    return input.persona === "decision_maker" ? "complexa" : "media";
  }
  if (input.icp.companySize === "mei" || input.icp.companySize === "me") {
    return "simples";
  }
  if (input.persona === "decision_maker") return "complexa";
  if (input.persona === "influencer") return "media";
  return "simples";
}

function resolveChannel(
  desired: SequenceChannel,
  usable: { email: boolean; whatsapp: boolean; linkedin: boolean },
): { channel: SequenceChannel; linkedinKind?: "message" | "connection_note" } {
  if (desired === "email" && usable.email) return { channel: "email" };
  if (desired === "whatsapp" && usable.whatsapp) return { channel: "whatsapp" };
  if (desired === "linkedin" && usable.linkedin)
    return { channel: "linkedin", linkedinKind: "message" };
  if (usable.email) return { channel: "email" };
  if (usable.whatsapp) return { channel: "whatsapp" };
  return { channel: "linkedin", linkedinKind: "message" };
}

function makeStep(input: {
  desiredChannel: SequenceChannel;
  desiredLinkedinKind?: "message" | "connection_note";
  usable: { email: boolean; whatsapp: boolean; linkedin: boolean };
  contactId?: string;
  delayDays: number;
  title: string;
  subject: string;
  body: string;
  variations: string[];
  condition?: SequenceCondition;
  branch?: SequenceBranch;
  touchKind: GeneratedSequenceStep["touchKind"];
}): GeneratedSequenceStep {
  const resolved = resolveChannel(input.desiredChannel, input.usable);
  const linkedinKind =
    resolved.channel === "linkedin"
      ? (input.desiredLinkedinKind ?? resolved.linkedinKind ?? "message")
      : "message";
  const trimmedBody =
    resolved.channel === "linkedin" && linkedinKind === "connection_note"
      ? input.body.slice(0, 295)
      : input.body;
  return {
    channel: resolved.channel,
    linkedinKind,
    ...(input.contactId ? { contactId: input.contactId } : {}),
    delayDays: input.delayDays,
    title: input.title,
    ...(resolved.channel === "email" ? { subject: input.subject } : {}),
    body: trimmedBody,
    ...(input.condition ? { condition: input.condition } : {}),
    ...(input.branch ? { branch: input.branch } : {}),
    variations: input.variations,
    touchKind: input.touchKind,
  };
}

/**
 * Generates a persona + ICP cadence sequence following the spreadsheet methodology:
 * - Selects Sales Framework per persona (GPCT / SPIN / BANT / BANT_DISCOVERY).
 * - Selects Cadence Tier (simples 10d, media 12d + LinkedIn, complexa 21d + LinkedIn + influencer touch).
 * - Generates explicit `replied` branching (`branch: "yes"` vs `branch: "no"`) + copy variations + cutoff rule.
 */
export function buildPersonaIcpSequence(input: {
  accountName: string;
  contactName?: string;
  contactId?: string;
  persona: SequencePersona;
  icp: IcpCadenceContext;
  tier?: CadenceTier;
  usable?: { email: boolean; whatsapp: boolean; linkedin: boolean };
}): GeneratedPersonaSequence {
  const usable = input.usable ?? { email: true, whatsapp: true, linkedin: true };
  const tier = input.tier ?? selectCadenceTier({ persona: input.persona, icp: input.icp });
  const cutoffDays = CADENCE_TIER_CUTOFF_DAYS[tier];
  const spec = PERSONA_FRAMEWORKS[input.persona];

  const greeting = input.contactName
    ? `Olá ${input.contactName}`
    : `Olá equipe ${input.accountName}`;
  const segmentText = input.icp.segment?.trim() || "seu segmento";
  const primaryPain =
    input.icp.pains?.[0]?.trim() || "gargalos operacionais que freiam o crescimento previsível";
  const secondaryPain =
    input.icp.pains?.[1]?.trim() || "falta de visibilidade e retrabalho entre áreas";
  const objective =
    input.icp.objectives?.[0]?.trim() ||
    "escalar resultados com previsibilidade e menor custo operacional";
  const valueProp =
    input.icp.valueProposition?.trim() ||
    `ajudar empresas de ${segmentText} a superar ${primaryPain}`;

  const steps: GeneratedSequenceStep[] = [];

  // Step 1: Opening touch tailored to persona framework + ICP pain
  steps.push(
    makeStep({
      desiredChannel: "email",
      usable,
      ...(input.contactId ? { contactId: input.contactId } : {}),
      delayDays: 0,
      title: `Abertura ${spec.framework} — ${input.accountName}`,
      subject:
        spec.framework === "GPCT"
          ? `${input.accountName}: metas em ${segmentText} e ${primaryPain}`
          : spec.framework === "SPIN"
            ? `Como reduzir ${primaryPain} na ${input.accountName}`
            : `Critérios técnicos para ${primaryPain} na ${input.accountName}`,
      body: `${greeting}, observando empresas de ${segmentText}, vemos com frequência o desafio de ${primaryPain}. Nosso foco (${spec.framework}) é ${valueProp} com atenção a ${spec.angle}. ${spec.openingCta}`,
      variations: [
        `${greeting}, temos apoiado líderes de ${segmentText} a ${objective} sem aumentar retrabalho com ${primaryPain}. ${spec.openingCta}`,
        `${greeting}, rápida pergunta sob a ótica de ${spec.framework}: ${primaryPain} ainda é prioridade na ${input.accountName} neste ciclo?`,
      ],
      touchKind: "opening",
    }),
  );

  // Branch YES (replied === "yes"): immediately routes to framework-specific qualification / scheduling
  steps.push(
    makeStep({
      desiredChannel: "email",
      usable,
      ...(input.contactId ? { contactId: input.contactId } : {}),
      delayDays: 0,
      title: `Resposta recebida (${spec.framework}) — avançar diagnóstico`,
      subject: `Re: Próximo passo — ${input.accountName}`,
      body: `${greeting}, obrigado pelo retorno! ${spec.replyYesNextStep} Posso enviar duas opções de horário nesta semana para aprofundarmos?`,
      variations: [
        `${greeting}, excelente retorno! Para aproveitarmos bem a conversa (${spec.framework}), já preparei um roteiro objetivo sobre ${primaryPain}. Qual horário funciona melhor?`,
      ],
      condition: "replied",
      branch: "yes",
      touchKind: "replied_yes_next",
    }),
  );

  // Branch NO (replied === "no"): follow-up touch 2 (WhatsApp / ligação)
  steps.push(
    makeStep({
      desiredChannel: "whatsapp",
      usable,
      ...(input.contactId ? { contactId: input.contactId } : {}),
      delayDays: 2,
      title: `Follow-up ${spec.framework} — reforço de valor`,
      subject: `Retomando: ${primaryPain} na ${input.accountName}`,
      body: `${greeting}, passei aqui rápido após meu e-mail sobre ${primaryPain} em ${segmentText}. Além disso, notamos impacto direto em ${secondaryPain}. ${spec.openingCta}`,
      variations: [
        `${greeting}, conseguiu ver minha mensagem sobre ${objective}? Posso resumir em 3 bullets como outras empresas de ${segmentText} resolveram ${primaryPain}.`,
      ],
      condition: "replied",
      branch: "no",
      touchKind: "follow_up",
    }),
  );

  // Tier MEDIA & COMPLEXA: LinkedIn touch
  if (tier === "media" || tier === "complexa") {
    if (tier === "complexa") {
      steps.push(
        makeStep({
          desiredChannel: "linkedin",
          desiredLinkedinKind: "connection_note",
          usable,
          ...(input.contactId ? { contactId: input.contactId } : {}),
          delayDays: 3,
          title: "Curtida / conexão LinkedIn (Cadência Complexa)",
          subject: `Conexão LinkedIn — ${input.accountName}`,
          body: `${greeting}, acompanho o trabalho da ${input.accountName} em ${segmentText} e gostaria de conectar por aqui sobre ${primaryPain}.`,
          variations: [
            `${greeting}, vi sua atuação na ${input.accountName} e gostaria de trocar ideias sobre ${objective}.`,
          ],
          condition: "replied",
          branch: "no",
          touchKind: "linkedin_engagement",
        }),
      );
    }

    steps.push(
      makeStep({
        desiredChannel: "linkedin",
        desiredLinkedinKind: "message",
        usable,
        ...(input.contactId ? { contactId: input.contactId } : {}),
        delayDays: tier === "complexa" ? 4 : 3,
        title: `Mensagem LinkedIn (${spec.framework})`,
        subject: `Ponto de vista sobre ${primaryPain}`,
        body: `${greeting}, compartilhando uma perspectiva direta (${spec.framework}): clientes de ${segmentText} têm atacado ${primaryPain} para alcançar ${objective}. Faz sentido trocarmos uma ideia breve?`,
        variations: [
          `${greeting}, deixei um ponto rápido sobre ${secondaryPain} e ${spec.angle}. Vale uma conversa de 10 minutos?`,
        ],
        condition: "replied",
        branch: "no",
        touchKind: "linkedin_message",
      }),
    );
  }

  // Tier COMPLEXA: explicit influencer / multi-thread touch + extended spacing up to 21 days
  if (tier === "complexa") {
    steps.push(
      makeStep({
        desiredChannel: "email",
        usable,
        delayDays: 5,
        title: "Mensagem ao Influenciador / Comitê (Cadência Complexa)",
        subject: `Alinhamento técnico na ${input.accountName} — ${primaryPain}`,
        body: `Olá time da ${input.accountName}, estamos compartilhando um benchmark de ${segmentText} sobre como eliminar ${primaryPain} e ${secondaryPain} sem atrito operacional. Quem do comitê técnico costuma avaliar esse tema?`,
        variations: [
          `Olá, para facilitar o alinhamento interno na ${input.accountName}, preparamos um comparativo prático de ROI e implementação para ${segmentText}. Posso encaminhar?`,
        ],
        condition: "replied",
        branch: "no",
        touchKind: "influencer_touch",
      }),
    );
  }

  // Value / case follow-up before cutoff
  steps.push(
    makeStep({
      desiredChannel: "email",
      usable,
      ...(input.contactId ? { contactId: input.contactId } : {}),
      delayDays: tier === "complexa" ? 4 : 3,
      title: `Case e prova social (${spec.framework})`,
      subject: `Case em ${segmentText}: resultado sobre ${primaryPain}`,
      body: `${greeting}, compartilho um exemplo prático em ${segmentText}: ao endereçar ${primaryPain} com foco em ${spec.angle}, a operação acelerou ${objective}. Se fizer sentido, posso mostrar o antes e depois em 10 minutos.`,
      variations: [
        `${greeting}, um resumo de 1 minuto de como resolvemos ${secondaryPain} em um cliente parecido com a ${input.accountName}. Vale olhar?`,
      ],
      condition: "replied",
      branch: "no",
      touchKind: "follow_up",
    }),
  );

  // Final cutoff step ("dar perdido" if no reply by cutoffDays)
  const usedDelay = steps
    .filter((s) => s.branch !== "yes")
    .reduce((sum, s) => sum + (s.delayDays ?? 0), 0);
  const finalDelay = Math.max(2, cutoffDays - usedDelay);

  steps.push(
    makeStep({
      desiredChannel: "email",
      usable,
      ...(input.contactId ? { contactId: input.contactId } : {}),
      delayDays: finalDelay,
      title: `Encerramento / Dia-limite (Dia ${cutoffDays})`,
      subject: `Encerrando por enquanto — ${input.accountName}`,
      body: `${greeting}, como não conseguimos contato até o dia ${cutoffDays}, vou encerrar esta cadência para não tomar seu tempo. Se ${primaryPain} voltar a ser prioridade na ${input.accountName}, basta responder por aqui.`,
      variations: [
        `${greeting}, fechando meu acompanhamento de ${cutoffDays} dias por aqui. Caso queira retomar o tema de ${objective} no futuro, fico à disposição.`,
      ],
      condition: "replied",
      branch: "no",
      touchKind: "replied_no_cutoff",
    }),
  );

  return {
    name: `Cadência ${tier} (${spec.framework}) — ${input.accountName}`,
    persona: input.persona,
    framework: spec.framework,
    frameworkLabel: spec.label,
    tier,
    cutoffDays,
    cutoffRule: `Se não houver resposta até o dia ${cutoffDays}, encerrar a sequência e marcar oportunidade como candidata a descartada (dar perdido).`,
    steps,
  };
}

export interface CutoffEvaluation {
  markAsLost: boolean;
  discardCandidate: boolean;
  elapsedDays: number;
  cutoffDays: number;
  recommendedStage: "discarded" | null;
  reason: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Evaluates the spreadsheet "dar perdido" cutoff rule for a cadence:
 * if no reply was received by `cutoffDays` (10 for simples, 12 for media, 21 for complexa),
 * the opportunity leaves the sequence flow and becomes a discard candidate.
 */
export function evaluateSequenceCutoff(input: {
  startedAt: Date;
  now: Date;
  tier: CadenceTier;
  hasReply: boolean;
}): CutoffEvaluation {
  const cutoffDays = CADENCE_TIER_CUTOFF_DAYS[input.tier];
  const elapsedDays = Math.max(
    0,
    Math.floor((input.now.getTime() - input.startedAt.getTime()) / DAY_MS),
  );

  if (input.hasReply) {
    return {
      markAsLost: false,
      discardCandidate: false,
      elapsedDays,
      cutoffDays,
      recommendedStage: null,
      reason: "Houve resposta do prospect; oportunidade segue no fluxo ativo.",
    };
  }

  if (elapsedDays >= cutoffDays) {
    return {
      markAsLost: true,
      discardCandidate: true,
      elapsedDays,
      cutoffDays,
      recommendedStage: "discarded",
      reason: `Sem resposta após ${elapsedDays} dias (limite de ${cutoffDays} dias na cadência ${input.tier}) — dar perdido e marcar como candidata a descartada.`,
    };
  }

  return {
    markAsLost: false,
    discardCandidate: false,
    elapsedDays,
    cutoffDays,
    recommendedStage: null,
    reason: `Dentro do prazo da cadência ${input.tier} (${elapsedDays}/${cutoffDays} dias).`,
  };
}
