import type { DiscardedSignalItem } from "./company-search-variants.js";

/**
 * Compact audit summary captured whenever `signal_collect` or `signal_run_batch` runs in a turn.
 * Used by the deterministic response guard to ensure no model ever delivers a bare "0 sinais" reply.
 */
export interface SignalTurnAudit {
  company: string;
  signalsChecked: string[];
  sourcesChecked: string[];
  queriesAttempted: string[];
  freshCount: number;
  discarded: DiscardedSignalItem[];
  usefulFacts: string[];
}

const CHECKED_MENTION_RE =
  /(checad|verificad|busc|font|pncp|bndes|receita|linkedin|google|gupy|crm|consult|sinais?\s+verificad)/i;
const NEXT_STEP_RE =
  /(pr[oó]ximo\s+passo|posso\s+|quer\s+que|sugiro|recomendo|decisores|monitoramento|comit[eê]|descoberta|enriquec)/i;
const DISCARD_OR_FACT_RE =
  /(descart|janela|antig|20\d{2}|porte|cnae|capital|est[aá]gio|dom[ií]nio|útil|contexto|perfil)/i;

/**
 * Deterministically detects a shallow/empty signal reply (e.g. "0 sinais encontrados" with no
 * visibility into what was checked, why items were discarded, useful facts, or next steps).
 */
export function isShallowSignalReply(
  replyText: string,
  audits: readonly SignalTurnAudit[],
): boolean {
  if (audits.length === 0) return false;
  const trimmed = replyText.trim();
  if (!trimmed) return true;
  if (trimmed.length < 160) return true;

  const hasChecked = CHECKED_MENTION_RE.test(trimmed);
  const hasNextStep = NEXT_STEP_RE.test(trimmed);
  const hasContext = DISCARD_OR_FACT_RE.test(trimmed);
  const hasDiscardedOrFacts = audits.some(
    (a) => a.discarded.length > 0 || a.usefulFacts.length > 0,
  );

  if (!hasChecked) return true;
  if (!hasNextStep) return true;
  if (hasDiscardedOrFacts && !hasContext) return true;
  return false;
}

/**
 * Builds a concise, factual Markdown addendum directly from the real tool execution audit data
 * (zero LLM calls, zero hallucinations).
 */
export function buildSignalAuditAddendum(audits: readonly SignalTurnAudit[]): string {
  const companies = [...new Set(audits.map((a) => a.company))];
  const signals = [...new Set(audits.flatMap((a) => a.signalsChecked))];
  const sources = [...new Set(audits.flatMap((a) => a.sourcesChecked))];
  const queries = [...new Set(audits.flatMap((a) => a.queriesAttempted))].slice(0, 6);
  const discarded = audits.flatMap((a) => a.discarded).slice(0, 5);
  const facts = [...new Set(audits.flatMap((a) => a.usefulFacts))].slice(0, 6);
  const freshTotal = audits.reduce((sum, a) => sum + a.freshCount, 0);

  const lines: string[] = [];
  lines.push(`**Resumo auditável (${companies.join(", ")})**`);
  lines.push(
    `- **Resultado:** ${freshTotal} evidência(s) recente(s) encontrada(s) em ${signals.length} sinal(is) checado(s).`,
  );
  if (sources.length > 0 || queries.length > 0) {
    const srcText = sources.length > 0 ? `Fontes: ${sources.join(", ")}.` : "";
    const queryText = queries.length > 0 ? ` Buscas: ${queries.join(" · ")}.` : "";
    lines.push(`- **O que foi checado:** ${srcText}${queryText}`.trim());
  }
  if (discarded.length > 0) {
    const reasons = discarded.map((d) => `${d.title} (${d.reason}: ${d.detail})`).join("; ");
    lines.push(`- **Itens descartados:** ${reasons}`);
  } else if (freshTotal === 0) {
    lines.push(
      "- **Motivo sem sinal recente:** nenhuma publicação ou registro dentro da janela ativa nas fontes consultadas (o histórico completo ficou salvo no log de buscas).",
    );
  }
  if (facts.length > 0) {
    lines.push(`- **O que apareceu de útil:** ${facts.join(" · ")}`);
  }
  lines.push(
    "- **Próximo passo:** posso buscar os decisores no comitê de compra, consultar os links brutos no log de buscas (`search_log_read`) ou manter monitoramento recorrente.",
  );
  return lines.join("\n");
}

/**
 * Guarantees every signal-monitoring reply meets the 5-section completeness bar across all models.
 * Returns the original reply untouched when already complete; otherwise appends the deterministic
 * structured audit addendum built strictly from real tool outputs.
 */
export function ensureCompleteSignalReply(
  replyText: string,
  audits: readonly SignalTurnAudit[],
): string {
  if (!isShallowSignalReply(replyText, audits)) return replyText;
  const addendum = buildSignalAuditAddendum(audits);
  const trimmed = replyText.trim();
  return trimmed ? `${trimmed}\n\n${addendum}` : addendum;
}
