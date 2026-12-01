import type { SignalSourceId } from "@althius/core/signal-catalog";
import { z } from "zod";
import type { SignalEvidence, SignalTarget } from "./treg-signal-collector.js";

/** Explicit versioned rubric identifier for factual verification of free-form prose signals. */
export const SIGNAL_FACT_VERIFIER_RUBRIC_VERSION = "signal-fact-verifier/v1";

/** Minimum confidence required to promote a free-form web/news item into an account signal. */
export const MIN_VERIFIED_PROSE_CONFIDENCE = 0.75;

/** Sources returning unstructured prose that must pass factual verification before automatic recording. */
export const PROSE_VERIFICATION_SOURCES: ReadonlySet<SignalSourceId> = new Set([
  "news",
  "web",
  "serp",
]);

export function requiresFactualProseVerification(sourceId: SignalSourceId): boolean {
  return PROSE_VERIFICATION_SOURCES.has(sourceId);
}

/** Provider-neutral LLM judge callback; reports judge cost separately from collector cost. */
export type SignalFactJudge = (input: {
  rubricVersion: string;
  systemPrompt: string;
  userPrompt: string;
}) => Promise<{ text: string; costMicros?: number }>;

const SignalFactVerdictSchema = z.object({
  isAboutTargetCompany: z.boolean(),
  isConcreteCompanyEvent: z.boolean(),
  eventDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  confidence: z.number().min(0).max(1),
  summary: z.string().trim().min(1).max(240),
  rejectReason: z
    .string()
    .trim()
    .max(200)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
});

export type SignalFactVerdict = z.infer<typeof SignalFactVerdictSchema>;

export type SignalFactVerificationResult =
  | {
      accepted: true;
      verdict: SignalFactVerdict;
      rubricVersion: string;
      judgeCostMicros: number;
    }
  | {
      accepted: false;
      status: "rejected" | "unqualified";
      reason: "outra_empresa" | "sem_relacao" | "baixa_confianca" | "verificador_indisponivel";
      detail: string;
      verdict?: SignalFactVerdict;
      rubricVersion: string;
      judgeCostMicros: number;
    };

export const SIGNAL_FACT_VERIFIER_SYSTEM_PROMPT = `You are a strict B2B factual signal verifier (rubric ${SIGNAL_FACT_VERIFIER_RUBRIC_VERSION}).
Your job is to decide whether a web article/snippet proves a REAL, CONCRETE business event performed by or directly affecting the SPECIFIC target company.

Return ONLY valid JSON with these exact keys:
{
  "isAboutTargetCompany": boolean,
  "isConcreteCompanyEvent": boolean,
  "eventDate": "YYYY-MM-DD" | null,
  "confidence": number, // 0.0 to 1.0
  "summary": string, // 1 concise factual sentence in pt-BR
  "rejectReason": string | null // null if accepted, short pt-BR reason if rejected
}

Calibrated examples:
1. Target: "Brisa Sistemas" (brisa.example). Article: "11 real benefits of microservices - TheServerSide (Mar 5, 2025)"
   -> isAboutTargetCompany: false, isConcreteCompanyEvent: false, confidence: 0.05, rejectReason: "Artigo educacional genérico sobre microserviços sem menção à Brisa Sistemas."
2. Target: "Brisa Sistemas" (brisa.example). Article: "How microservices patterns made Uber's architecture perform better (Sep 27, 2024)"
   -> isAboutTargetCompany: false, isConcreteCompanyEvent: false, confidence: 0.02, rejectReason: "Artigo técnico sobre terceiros, sem relação com a Brisa Sistemas."
3. Target: "Nexo Tech" (nexotech.example). Article: "NEXO - Programme d'amélioration de l'habitat (habitat.gouv.example)"
   -> isAboutTargetCompany: false, isConcreteCompanyEvent: false, confidence: 0.01, rejectReason: "Sigla estrangeira homônima sem relação com a empresa brasileira."
4. Target: "Nexo Tech" (nexotech.example). Article: "Nexo Tech anuncia expansão da operação de engenharia em São Paulo e contratação de 40 devs (2026-11-20)"
   -> isAboutTargetCompany: true, isConcreteCompanyEvent: true, eventDate: "2026-11-20", confidence: 0.92, summary: "Nexo Tech anunciou expansão em São Paulo com 40 novas vagas de engenharia.", rejectReason: null

Strict rules:
- Set isAboutTargetCompany=true ONLY when the text clearly refers to THIS specific company (matching brand/legal name, domain, CNPJ, or Brazilian context), never a homonym, unrelated brand, or third-party case study.
- Set isConcreteCompanyEvent=true ONLY when the company actually did or experienced a concrete business event (expansion, funding, M&A, major contract, hiring wave, executive change, new facility/unit, regulatory/legal event, product launch). Generic tutorials, glossaries, homepages, or industry lists are ALWAYS false.
- When unsure, fail closed (lower confidence below 0.75 or set boolean to false).`;

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Verifier returned no JSON object");
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

/**
 * Verifies a free-form web/news evidence item against the target company using the versioned
 * factual rubric. Always fails closed when no judge is configured or when the judge errors.
 */
export async function verifyProseSignalFact(input: {
  target: Pick<SignalTarget, "name" | "tradeName" | "domain" | "cnpj" | "topic">;
  item: Pick<SignalEvidence, "url" | "title" | "snippet" | "publishedAt">;
  signalTypeId: string;
  judge?: SignalFactJudge | undefined;
}): Promise<SignalFactVerificationResult> {
  if (!input.judge) {
    return {
      accepted: false,
      status: "unqualified",
      reason: "verificador_indisponivel",
      detail:
        "Notícia/artigo web exige verificador factual ativo para ser registrado automaticamente na conta.",
      rubricVersion: SIGNAL_FACT_VERIFIER_RUBRIC_VERSION,
      judgeCostMicros: 0,
    };
  }

  const userPrompt = [
    `Target company: ${input.target.name}`,
    input.target.tradeName ? `Trade name: ${input.target.tradeName}` : null,
    input.target.domain ? `Domain: ${input.target.domain}` : null,
    input.target.cnpj ? `CNPJ: ${input.target.cnpj}` : null,
    `Signal type requested: ${input.signalTypeId}`,
    `Candidate URL: ${input.item.url ?? "(none)"}`,
    `Candidate publishedAt: ${input.item.publishedAt ?? "(unknown)"}`,
    `Candidate title: ${input.item.title}`,
    `Candidate snippet/content: ${input.item.snippet}`,
  ]
    .filter(Boolean)
    .join("\n");

  let judgeCostMicros = 0;
  try {
    const response = await input.judge({
      rubricVersion: SIGNAL_FACT_VERIFIER_RUBRIC_VERSION,
      systemPrompt: SIGNAL_FACT_VERIFIER_SYSTEM_PROMPT,
      userPrompt,
    });
    judgeCostMicros = Math.max(0, Math.round(response.costMicros ?? 0));
    const parsed = SignalFactVerdictSchema.safeParse(extractJsonObject(response.text));
    if (!parsed.success) {
      return {
        accepted: false,
        status: "unqualified",
        reason: "verificador_indisponivel",
        detail: "Verificador factual retornou contrato inválido; item não promovido a sinal.",
        rubricVersion: SIGNAL_FACT_VERIFIER_RUBRIC_VERSION,
        judgeCostMicros,
      };
    }

    const verdict = parsed.data;
    if (!verdict.isAboutTargetCompany) {
      return {
        accepted: false,
        status: "rejected",
        reason: "outra_empresa",
        detail:
          verdict.rejectReason || `Conteúdo não trata da empresa específica ${input.target.name}.`,
        verdict,
        rubricVersion: SIGNAL_FACT_VERIFIER_RUBRIC_VERSION,
        judgeCostMicros,
      };
    }
    if (!verdict.isConcreteCompanyEvent) {
      return {
        accepted: false,
        status: "rejected",
        reason: "sem_relacao",
        detail:
          verdict.rejectReason ||
          "Conteúdo não descreve um evento ou ação concreta de negócio da empresa.",
        verdict,
        rubricVersion: SIGNAL_FACT_VERIFIER_RUBRIC_VERSION,
        judgeCostMicros,
      };
    }
    if (verdict.confidence < MIN_VERIFIED_PROSE_CONFIDENCE) {
      return {
        accepted: false,
        status: "rejected",
        reason: "baixa_confianca",
        detail:
          verdict.rejectReason ||
          `Confiança factual insuficiente (${Math.round(verdict.confidence * 100)}% < ${Math.round(MIN_VERIFIED_PROSE_CONFIDENCE * 100)}%).`,
        verdict,
        rubricVersion: SIGNAL_FACT_VERIFIER_RUBRIC_VERSION,
        judgeCostMicros,
      };
    }

    return {
      accepted: true,
      verdict,
      rubricVersion: SIGNAL_FACT_VERIFIER_RUBRIC_VERSION,
      judgeCostMicros,
    };
  } catch (error) {
    return {
      accepted: false,
      status: "unqualified",
      reason: "verificador_indisponivel",
      detail: `Erro no verificador factual (${error instanceof Error ? error.message : "falha desconhecida"}); item não promovido.`,
      rubricVersion: SIGNAL_FACT_VERIFIER_RUBRIC_VERSION,
      judgeCostMicros,
    };
  }
}
