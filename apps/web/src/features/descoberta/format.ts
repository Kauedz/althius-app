import type { DescobertaCompany } from "@althius/contracts";

/**
 * Parses compact Brazilian and international numeric shorthand such as
 * "500K", "500 mil", "3,5M", "3.5M", "3,5 mi", "1,2B", "R$ 250.000", or "81000".
 */
export function parseCompactNumber(raw: string): number | undefined {
  const cleaned = raw
    .trim()
    .replace(/^r\$\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return undefined;

  const match =
    /^([+-]?\d[\d.,]*)\s*(k|mil|m|mi|milhao|milhoes|milhão|milhões|b|bi|bilhao|bilhoes|bilhão|bilhões)?$/i.exec(
      cleaned,
    );
  if (!match) return undefined;

  const numberPart = match[1] ?? "";
  const suffix = (match[2] ?? "").toLowerCase();
  if (numberPart.startsWith("-")) return undefined;

  let multiplier = 1;
  if (suffix === "k" || suffix === "mil") {
    multiplier = 1_000;
  } else if (suffix.startsWith("m")) {
    multiplier = 1_000_000;
  } else if (suffix.startsWith("b")) {
    multiplier = 1_000_000_000;
  }

  let normalized = numberPart;
  if (multiplier > 1) {
    // With a multiplier ("3,5M" or "3.5M"), a single comma or dot is a decimal separator.
    const lastComma = normalized.lastIndexOf(",");
    const lastDot = normalized.lastIndexOf(".");
    if (lastComma >= 0 && lastDot >= 0) {
      if (lastComma > lastDot) {
        normalized = normalized.replace(/\./g, "").replace(",", ".");
      } else {
        normalized = normalized.replace(/,/g, "");
      }
    } else if (lastComma >= 0) {
      normalized = normalized.replace(",", ".");
    }
  } else {
    // Without a multiplier: "250.000" or "1.250.000,50" uses pt-BR thousands dots.
    if (normalized.includes(",")) {
      normalized = normalized.replace(/\./g, "").replace(",", ".");
    } else if (/^\d{1,3}(\.\d{3})+$/.test(normalized)) {
      normalized = normalized.replace(/\./g, "");
    }
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return Math.round(parsed * multiplier);
}

/**
 * Formats large counts in Driva/pt-BR compact style (e.g. 27_300_000 -> "27,3M", 500_000 -> "500K").
 */
export function formatCompactCount(value: number, locale = "pt-BR"): string {
  if (!Number.isFinite(value) || value < 0) return "0";
  const decimalSep = locale.toLowerCase().startsWith("en") ? "." : ",";
  const formatUnit = (scaled: number, unit: string) => {
    const rounded = scaled >= 100 ? Math.round(scaled) : Math.round(scaled * 10) / 10;
    const text = Number.isInteger(rounded)
      ? String(rounded)
      : rounded.toFixed(1).replace(".", decimalSep);
    return `${text}${unit}`;
  };
  if (value >= 1_000_000_000) return formatUnit(value / 1_000_000_000, "B");
  if (value >= 1_000_000) return formatUnit(value / 1_000_000, "M");
  if (value >= 10_000) return formatUnit(value / 1_000, "K");
  return new Intl.NumberFormat(locale).format(Math.round(value));
}

/** Formats BRL amounts compactly (e.g. 500_000 -> "R$ 500K", 3_500_000 -> "R$ 3,5M"). */
export function formatCompactBrl(value: number, locale = "pt-BR"): string {
  if (value >= 10_000) return `R$ ${formatCompactCount(value, locale)}`;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(value);
}

/** Formats a 14-digit CNPJ or 8-digit CNPJ root for display. */
export function formatCnpjDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 14) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
  }
  if (digits.length === 8) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}`;
  }
  return raw;
}

/** Formats an 8-digit Brazilian CEP as XXXXX-XXX. */
export function formatCepDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 8) return `${digits.slice(0, 5)}-${digits.slice(5, 8)}`;
  return raw;
}

/** Extracts a bare hostname from a URL or domain string. */
export function bareDomain(urlOrDomain: string | null | undefined): string | undefined {
  const trimmed = urlOrDomain?.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    return url.hostname.replace(/^www\./i, "").toLowerCase() || undefined;
  } catch {
    return undefined;
  }
}

/** Splits bulk pasted text into valid 8/14-digit CNPJs (max 200) and company names (max 50). */
export function parseBulkIdentifiers(raw: string): { cnpjs: string[]; names: string[] } {
  const cnpjs = new Set<string>();
  const names = new Set<string>();
  const tokens = raw
    .split(/[\r\n;,\t]+/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const token of tokens) {
    const digits = token.replace(/\D/g, "");
    const looksNumeric = /^[\d.\-/\s]+$/.test(token);
    if (looksNumeric && (digits.length === 8 || digits.length === 14)) {
      if (cnpjs.size < 200) cnpjs.add(digits);
      continue;
    }
    if (!looksNumeric && token.length >= 2 && names.size < 50) {
      names.add(token.slice(0, 120));
    }
  }
  return { cnpjs: [...cnpjs], names: [...names] };
}

function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** Serializes Descoberta company rows to UTF-8 CSV for spreadsheet export. */
export function descobertaCompaniesToCsv(
  rows: readonly DescobertaCompany[],
  tagsByCnpj: Readonly<Record<string, readonly string[]>> = {},
): string {
  const headers = [
    "CNPJ",
    "Nome Fantasia",
    "Razão Social",
    "Matriz/Filial",
    "UF",
    "Município",
    "Bairro",
    "CEP",
    "CNAE Principal",
    "Atividade",
    "Porte",
    "Simples Nacional",
    "MEI",
    "Capital Social (R$)",
    "Funcionários (Estimado)",
    "Telefone (Receita)",
    "Domínio E-mail",
    "Site",
    "LinkedIn",
    "Instagram",
    "Facebook",
    "Dívida Ativa PGFN (R$)",
    "Etiquetas",
  ];
  const lines = [headers.join(",")];
  for (const row of rows) {
    const tags = (tagsByCnpj[row.cnpj] ?? []).join("; ");
    lines.push(
      [
        formatCnpjDisplay(row.cnpj),
        row.tradeName ?? "",
        row.legalName ?? "",
        row.headOffice ? "Matriz" : "Filial",
        row.state,
        row.city,
        row.district ?? "",
        row.postalCode ? formatCepDisplay(row.postalCode) : "",
        row.cnae,
        row.cnaeText ?? "",
        row.size ?? "",
        row.simples === true ? "Sim" : row.simples === false ? "Não" : "",
        row.mei === true ? "Sim" : row.mei === false ? "Não" : "",
        row.capital ?? "",
        row.employeeBand?.label ?? "",
        row.phone ?? "",
        row.emailDomain ?? "",
        row.website ?? "",
        row.linkedin ?? "",
        row.instagram ?? "",
        row.facebook ?? "",
        row.debtTotal ?? "",
        tags,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\n");
}
