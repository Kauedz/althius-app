import type { SignalEvidence, SignalTarget } from "./treg-signal-collector.js";

export type SearchStrategyKind = "trade_name" | "short_legal_name" | "domain" | "linkedin" | "cnpj";

export interface CompanySearchVariant {
  strategy: SearchStrategyKind;
  term: string;
  /** True when the term should be wrapped in quotes for exact matching. */
  quoted: boolean;
}

export type SignalDiscardReason =
  | "fora_da_janela"
  | "ja_registrado"
  | "outra_empresa"
  | "sem_relacao";

export interface DiscardedSignalItem {
  url: string | null;
  title: string;
  snippet: string;
  publishedAt: string | null;
  reason: SignalDiscardReason;
  detail: string;
}

const LEGAL_SUFFIX_RE =
  /\b(ltda\.?|s\.?\s*a\.?|s\/a|eireli|me|epp|mei|ss|s\/s|sociedade\s+simples|sociedade\s+anonima|sociedade\s+limitada|participacoes|holding|comercio|servicos|industria|empreendimentos|assessoria|consultoria|desenvolvimento\s+de\s+sistemas|tecnologia\s+da\s+informacao|solucoes\s+em\s+tecnologia|solucoes\s+digitais|sistemas\s+ltda)\b/gi;

const STOPWORDS = new Set(["de", "da", "do", "das", "dos", "e", "em", "para", "com"]);

function stripAccents(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "");
}

function cleanWhitespace(value: string): string {
  return value
    .replace(/[^\p{L}\p{N}.&\-/\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatCnpj(digits: string): string {
  const clean = digits.replace(/\D/g, "");
  if (clean.length !== 14) return clean;
  return `${clean.slice(0, 2)}.${clean.slice(2, 5)}.${clean.slice(5, 8)}/${clean.slice(8, 12)}-${clean.slice(12)}`;
}

/**
 * Strips verbose Brazilian corporate suffixes ("LTDA", "S.A.", "DESENVOLVIMENTO DE SISTEMAS", etc.)
 * while preserving the core brand name (e.g., "OPAH IT CONSULTING DESENVOLVIMENTO DE SISTEMAS LTDA" -> "Opah IT Consulting").
 */
export function stripLegalSuffixes(rawName: string): string {
  const original = cleanWhitespace(rawName);
  if (!original) return "";
  const stripped = cleanWhitespace(stripAccents(original).replace(LEGAL_SUFFIX_RE, " "));
  const words = stripped.split(/\s+/).filter(Boolean);
  // Drop trailing dangling prepositions like "de", "e"
  while (words.length > 1 && STOPWORDS.has((words[words.length - 1] ?? "").toLowerCase())) {
    words.pop();
  }
  if (words.length === 0) {
    return original.split(/\s+/).slice(0, 3).join(" ");
  }
  return words.slice(0, 4).join(" ");
}

/**
 * Produces an ordered, deduplicated sequence of search strategies for a target company,
 * avoiding overly restrictive full legal name quotes on the first attempt and ensuring at least
 * a secondary strategy (domain, short name, LinkedIn slug, or CNPJ) is available when strategy #1 is empty.
 */
export function companySearchVariants(
  target: Pick<SignalTarget, "name" | "domain" | "linkedin" | "cnpj"> & { tradeName?: string },
): CompanySearchVariant[] {
  const variants: CompanySearchVariant[] = [];
  const seen = new Set<string>();
  const push = (strategy: SearchStrategyKind, term: string, quoted: boolean) => {
    const clean = term.trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) return;
    seen.add(key);
    variants.push({ strategy, term: clean, quoted });
  };

  const trade = target.tradeName?.trim();
  if (trade && trade.length >= 2) {
    push("trade_name", trade, trade.split(/\s+/).length <= 3);
  }

  const shortLegal = stripLegalSuffixes(target.name);
  if (shortLegal) {
    const words = shortLegal.split(/\s+/);
    // Short brand names (<= 3 words) benefit from quotes; longer ones work better unquoted.
    push("short_legal_name", shortLegal, words.length <= 3);
    // If stripping left > 2 words (e.g. "Opah It Consulting"), also offer the compact 2-word core brand.
    if (words.length > 2) {
      push("trade_name", words.slice(0, 2).join(" "), true);
    }
  }

  const domain = target.domain
    ?.trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
  if (domain?.includes(".")) {
    push("domain", domain, false);
  }

  const linkedin = target.linkedin?.trim();
  if (linkedin) {
    const slug = linkedin.match(/linkedin\.com\/company\/([^/?#]+)/i)?.[1] ?? linkedin;
    if (slug && slug.length >= 2) {
      push("linkedin", `site:linkedin.com/company/${slug}`, false);
    }
  }

  const cnpjDigits = target.cnpj?.replace(/\D/g, "") ?? "";
  if (cnpjDigits.length === 14) {
    push("cnpj", formatCnpj(cnpjDigits), true);
  }

  if (variants.length === 0 && target.name.trim()) {
    push("short_legal_name", target.name.trim(), false);
  }

  return variants;
}

/**
 * Classifies whether a collected evidence item should be discarded (e.g. outside the recency window
 * or already recorded on the account) while preserving a clear human-readable reason for the audit log.
 */
export function classifySignalItem(
  item: SignalEvidence,
  options: {
    now?: Date;
    windowDays?: number;
    knownDedupeKeys?: ReadonlySet<string>;
  } = {},
): { keep: true } | { keep: false; discarded: DiscardedSignalItem } {
  if (options.knownDedupeKeys?.has(item.dedupeKey)) {
    return {
      keep: false,
      discarded: {
        url: item.url,
        title: item.title,
        snippet: item.snippet.slice(0, 240),
        publishedAt: item.publishedAt,
        reason: "ja_registrado",
        detail: "Sinal já registrado anteriormente nesta conta.",
      },
    };
  }

  const windowDays = options.windowDays ?? 90;
  if (item.publishedAt && windowDays > 0) {
    const parsed = Date.parse(item.publishedAt);
    const nowMs = (options.now ?? new Date()).getTime();
    if (Number.isFinite(parsed)) {
      const ageDays = Math.floor((nowMs - parsed) / 86_400_000);
      if (ageDays > windowDays) {
        return {
          keep: false,
          discarded: {
            url: item.url,
            title: item.title,
            snippet: item.snippet.slice(0, 240),
            publishedAt: item.publishedAt,
            reason: "fora_da_janela",
            detail: `Publicado em ${item.publishedAt.slice(0, 10)} (${ageDays} dias atrás, fora da janela de ${windowDays} dias).`,
          },
        };
      }
    }
  }

  return { keep: true };
}
