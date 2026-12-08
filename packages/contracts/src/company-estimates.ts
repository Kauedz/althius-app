/**
 * Estimated staff band and Simples Nacional annex, derived from the Federal Revenue's porte and CNAE.
 * These are estimates (the registry does not publish headcount or the annex), shown as such in the UI.
 */

/** Industry CNAE sections that IBGE counts with the wider staff bands (indústria). */
const INDUSTRY_PREFIXES = [
  "05",
  "06",
  "07",
  "08",
  "09",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
  "19",
  "20",
  "21",
  "22",
  "23",
  "24",
  "25",
  "26",
  "27",
  "28",
  "29",
  "30",
  "31",
  "32",
  "33",
];

export type EmployeeBand = {
  min: number;
  max: number;
  label: string;
  source: "estimate-porte";
};

/**
 * The staff band inferred from porte (and MEI), wider for industry CNAEs, as IBGE size classes do.
 * Unknown porte yields no band: a search that asks for a headcount keeps those companies (same as other unknown filters).
 */
export function employeeBandOf(
  size: string | null | undefined,
  mei: boolean | null | undefined,
  mainCnae?: string | null,
): EmployeeBand | undefined {
  if (mei === true) return { min: 1, max: 1, label: "1", source: "estimate-porte" };
  const industry = Boolean(
    mainCnae && INDUSTRY_PREFIXES.some((prefix) => mainCnae.startsWith(prefix)),
  );
  if (size === "01") {
    return industry
      ? { min: 1, max: 19, label: "1-19", source: "estimate-porte" }
      : { min: 1, max: 9, label: "1-9", source: "estimate-porte" };
  }
  if (size === "03") {
    return industry
      ? { min: 20, max: 99, label: "20-99", source: "estimate-porte" }
      : { min: 10, max: 49, label: "10-49", source: "estimate-porte" };
  }
  if (size === "05") {
    return industry
      ? { min: 100, max: 999_999, label: "100+", source: "estimate-porte" }
      : { min: 50, max: 999_999, label: "50+", source: "estimate-porte" };
  }
  return undefined;
}

/** Whether an estimated band overlaps the inclusive headcount range asked for. Unknown band is kept. */
export function employeeBandOverlaps(
  band: EmployeeBand | undefined,
  min?: number,
  max?: number,
): boolean {
  if (!band) return true;
  if (min !== undefined && band.max < min) return false;
  if (max !== undefined && band.min > max) return false;
  return true;
}

/**
 * Default Simples annex for a CNAE, by the longest matching prefix.
 * Annex III vs V can change with fator R; this is the usual annex of the activity, labelled as an estimate.
 *
 * Anexo I comércio; II indústria; III serviços; IV construção, vigilância e limpeza; V serviços intelectuais.
 */
export const SIMPLES_ANNEX_PREFIXES: ReadonlyArray<{ prefix: string; annex: number }> = [
  // Industry (Anexo II) — divisions 05-33
  ...[
    "05",
    "06",
    "07",
    "08",
    "09",
    "10",
    "11",
    "12",
    "13",
    "14",
    "15",
    "16",
    "17",
    "18",
    "19",
    "20",
    "21",
    "22",
    "23",
    "24",
    "25",
    "26",
    "27",
    "28",
    "29",
    "30",
    "31",
    "32",
    "33",
  ].map((prefix) => ({ prefix, annex: 2 })),
  // Construction (Anexo IV)
  { prefix: "41", annex: 4 },
  { prefix: "42", annex: 4 },
  { prefix: "43", annex: 4 },
  // Trade (Anexo I)
  { prefix: "45", annex: 1 },
  { prefix: "46", annex: 1 },
  { prefix: "47", annex: 1 },
  // Transport and some services default to Anexo III
  { prefix: "49", annex: 3 },
  { prefix: "50", annex: 3 },
  { prefix: "51", annex: 3 },
  { prefix: "52", annex: 3 },
  { prefix: "53", annex: 3 },
  { prefix: "55", annex: 3 },
  { prefix: "56", annex: 3 },
  { prefix: "58", annex: 3 },
  { prefix: "59", annex: 3 },
  { prefix: "60", annex: 3 },
  { prefix: "61", annex: 3 },
  { prefix: "63", annex: 3 },
  { prefix: "64", annex: 3 },
  { prefix: "65", annex: 3 },
  { prefix: "66", annex: 3 },
  { prefix: "68", annex: 3 },
  { prefix: "75", annex: 3 },
  { prefix: "77", annex: 3 },
  { prefix: "79", annex: 3 },
  { prefix: "82", annex: 3 },
  { prefix: "84", annex: 3 },
  { prefix: "85", annex: 3 },
  { prefix: "86", annex: 3 },
  { prefix: "87", annex: 3 },
  { prefix: "88", annex: 3 },
  { prefix: "90", annex: 3 },
  { prefix: "91", annex: 3 },
  { prefix: "92", annex: 3 },
  { prefix: "93", annex: 3 },
  { prefix: "94", annex: 3 },
  { prefix: "95", annex: 3 },
  { prefix: "96", annex: 3 },
  { prefix: "97", annex: 3 },
  // Intellectual / professional services (Anexo V; fator R may move them to III)
  { prefix: "62", annex: 5 },
  { prefix: "69", annex: 5 },
  { prefix: "70", annex: 5 },
  { prefix: "71", annex: 5 },
  { prefix: "72", annex: 5 },
  { prefix: "73", annex: 5 },
  { prefix: "74", annex: 5 },
  // Vigilância (80) and limpeza (812) — Anexo IV
  { prefix: "80", annex: 4 },
  { prefix: "812", annex: 4 },
  { prefix: "81", annex: 3 },
];

const ANNEX_BY_LONGEST = [...SIMPLES_ANNEX_PREFIXES].sort(
  (a, b) => b.prefix.length - a.prefix.length,
);

/** The usual Simples annex of a CNAE subclass, or undefined when the activity is not mapped. */
export function simplesAnnexOf(cnae: string | null | undefined): number | undefined {
  const digits = (cnae ?? "").replace(/\D/g, "");
  if (digits.length < 2) return undefined;
  const hit = ANNEX_BY_LONGEST.find((row) => digits.startsWith(row.prefix));
  return hit?.annex;
}

/** Natureza jurídica group: 1 public, 2 private business, 3 non-profit, 4 individuals, 5 extraterritorial. */
export type LegalNatureKind =
  | "publica"
  | "privada"
  | "sem_fins_lucrativos"
  | "pessoa_fisica"
  | "extraterritorial";

export function legalNatureKindOf(code: string | null | undefined): LegalNatureKind | undefined {
  const first = (code ?? "").trim()[0];
  if (first === "1") return "publica";
  if (first === "2") return "privada";
  if (first === "3") return "sem_fins_lucrativos";
  if (first === "4") return "pessoa_fisica";
  if (first === "5") return "extraterritorial";
  return undefined;
}
