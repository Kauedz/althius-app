import type { CommitteeRole } from "@althius/contracts";
import { COMMITTEE_ROLES } from "@althius/contracts";

/**
 * Optional ICP persona hints (aligned with "Antes de Vender Desenhe.xlsx" — Perfil 1 Champion, Perfil 2 Decisor,
 * Perfil 3 Influenciador) so workspace-defined roles can refine deterministic classification.
 */
export interface PersonaProfileHint {
  persona: Exclude<CommitteeRole, "other">;
  titles?: string[];
  buyingRole?: string;
  objectives?: string[];
  challenges?: string[];
  metrics?: string[];
}

export interface PersonaClassifierInput {
  title?: string | null;
  department?: string | null;
  /** Affected area(s) of the product/ICP (e.g. ["vendas", "marketing", "comercial"]). */
  targetAreas?: string[];
  /** Custom persona definitions from the workspace ICP Grifo. */
  icpPersonas?: PersonaProfileHint[];
  /** Optional LLM fallback invoked only when deterministic rules and ICP hints cannot decide. */
  llmFallback?: (
    input: Omit<PersonaClassifierInput, "llmFallback">,
  ) => Promise<{ persona: CommitteeRole; reason?: string } | null>;
}

export interface PersonaClassification {
  persona: CommitteeRole;
  confidence: "high" | "medium" | "low";
  source: "deterministic" | "icp_profile" | "llm";
  reason: string;
}

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const DECISION_MAKER_PATTERNS: RegExp[] = [
  /\b(ceo|cfo|coo|cto|cmo|cro|cio|cpo|cso|chro|ciso)\b/,
  /\bchief\s+[a-z]+\s+officer\b/,
  /\bc-level\b/,
  /\b(presidente|vice-presidente|vice presidente|vp)\b/,
  /\b(socio|soci[oa]-administrador|socio administrador|administrador|fundador|co-fundador|cofundador|founder|co-founder|cofounder|owner|proprietario|dono|managing partner)\b/,
  /\b(diretor|diretora|director|superintendente|conselheiro|board member)\b/,
];

const CHAMPION_PATTERNS: RegExp[] = [
  /\b(head|gerente|manager|coordenador|coordenadora|coordinator|lider|leader|team lead|supervisor|supervisora|product owner|revops|sales ops|marketing ops|growth)\b/,
];

const INFLUENCER_PATTERNS: RegExp[] = [
  /\b(analista|analyst|especialista|specialist|consultor|consultora|consultant|arquiteto|arquiteta|architect|engenheiro|engenheira|engineer|desenvolvedor|desenvolvedora|developer|tech lead|controller|auditor|auditora|pmo|scrum master)\b/,
  /\b(juridico|advogado|advogada|legal|compliance|seguranca da informacao|infosec|security|compras|comprador|compradora|procurement|suprimentos|ti|tecnologia da informacao)\b/,
  /\b(executivo de contas|account executive|sdr|bdr|pre-vendas|prevendas)\b/,
];

const ADJACENT_INFLUENCER_AREAS = [
  "juridico",
  "legal",
  "compliance",
  "compras",
  "procurement",
  "suprimentos",
  "seguranca",
  "infosec",
  "auditoria",
  "controladoria",
];

function matchesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function matchIcpPersonas(
  foldedTitle: string,
  icpPersonas: PersonaProfileHint[] | undefined,
): PersonaClassification | null {
  if (!foldedTitle || !icpPersonas?.length) return null;
  for (const hint of icpPersonas) {
    for (const candidateTitle of hint.titles ?? []) {
      const normalized = fold(candidateTitle);
      if (normalized.length >= 3 && foldedTitle.includes(normalized)) {
        return {
          persona: hint.persona,
          confidence: "high",
          source: "icp_profile",
          reason: `Cargo corresponde ao perfil "${hint.persona}" definido no ICP (${candidateTitle}).`,
        };
      }
    }
  }
  return null;
}

/**
 * Deterministic persona classifier (G29):
 * 1. Matches custom ICP Grifo persona titles when supplied.
 * 2. C-level, sócios, fundadores, presidentes, VPs e diretores -> "decision_maker" (Decisor).
 * 3. Gerentes, coordenadores, heads e líderes da área afetada -> "champion" (Buyer Champion).
 *    (Gerentes/coordenadores de áreas puramente adjacentes como Jurídico/Compras/Compliance quando há targetAreas
 *     diferentes -> "influencer").
 * 4. Especialistas, analistas, consultores, arquitetos, compras, jurídico, TI -> "influencer" (Influenciador).
 * 5. Unmatched / generic / empty -> "other" (Outros).
 */
export function classifyPersonaDeterministic(
  input: Omit<PersonaClassifierInput, "llmFallback">,
): PersonaClassification {
  const combined = fold([input.title, input.department].filter(Boolean).join(" "));
  if (!combined) {
    return {
      persona: "other",
      confidence: "low",
      source: "deterministic",
      reason: "Cargo não informado.",
    };
  }

  const fromIcp = matchIcpPersonas(combined, input.icpPersonas);
  if (fromIcp) return fromIcp;

  if (matchesAny(combined, DECISION_MAKER_PATTERNS)) {
    return {
      persona: "decision_maker",
      confidence: "high",
      source: "deterministic",
      reason: "Cargo executivo / societário com poder de decisão (C-level, sócio, diretor ou VP).",
    };
  }

  if (matchesAny(combined, CHAMPION_PATTERNS)) {
    const foldedTargets = (input.targetAreas ?? []).map(fold).filter(Boolean);
    const inTargetArea =
      foldedTargets.length > 0 && foldedTargets.some((area) => combined.includes(area));
    const inAdjacentArea = ADJACENT_INFLUENCER_AREAS.some((area) => combined.includes(area));

    if (inAdjacentArea && !inTargetArea) {
      return {
        persona: "influencer",
        confidence: "medium",
        source: "deterministic",
        reason:
          "Liderança de área adjacente (ex.: Compras, Jurídico, Compliance) atua como influenciador.",
      };
    }

    return {
      persona: "champion",
      confidence: "high",
      source: "deterministic",
      reason: "Gerente, coordenador, head ou líder operacional da área atua como Champion.",
    };
  }

  if (matchesAny(combined, INFLUENCER_PATTERNS)) {
    return {
      persona: "influencer",
      confidence: "medium",
      source: "deterministic",
      reason: "Cargo técnico, consultivo ou de área adjacente atua como Influenciador.",
    };
  }

  return {
    persona: "other",
    confidence: "low",
    source: "deterministic",
    reason: "Cargo não corresponde claramente a Decisor, Champion ou Influenciador.",
  };
}

/**
 * Classifies a committee contact into one of the four personas ("decision_maker", "champion", "influencer", "other").
 * Deterministic rules always run first; optional LLM fallback is called only when deterministic rules return "other".
 */
export async function classifyPersona(
  input: PersonaClassifierInput,
): Promise<PersonaClassification> {
  const deterministic = classifyPersonaDeterministic(input);
  if (deterministic.persona !== "other" || !input.llmFallback || !input.title?.trim()) {
    return deterministic;
  }

  try {
    const { llmFallback: _ignored, ...rest } = input;
    const llmResult = await input.llmFallback(rest);
    if (llmResult && COMMITTEE_ROLES.includes(llmResult.persona)) {
      return {
        persona: llmResult.persona,
        confidence: llmResult.persona === "other" ? "low" : "medium",
        source: "llm",
        reason:
          llmResult.reason ?? "Classificado via LLM quando a regra determinística não decidiu.",
      };
    }
  } catch {
    // Fallback errors never fail contact classification; keep deterministic "other".
  }

  return deterministic;
}
