/**
 * Daily Receita maintenance helpers: read the official WebDAV month listing's last-modified
 * so a mid-month republish can be reimported, and optionally ingest a JSON list of newly
 * opened CNPJs when ALTHIUS_CNPJ_DAILY_URL (or an explicit url) is configured.
 *
 * The Federal Revenue's open CNPJ dump is monthly. There is no official daily national
 * dump, so nova-empresa-aberta (openedWithinDays: 30 by default, selectable 30/60/90)
 * stays limited to companies in the last imported month until a newer dump (or a configured daily JSON) appears.
 */
export type DailyCnpjRow = {
  cnpj: string;
  legalName?: string;
  openedAt?: string;
  city?: string;
  state?: string;
  cnae?: string;
  size?: string;
  mei?: boolean;
  capital?: number;
};

const LAST_MODIFIED_RE = /<[^:>]*:?getlastmodified>\s*([^<]+)\s*<\/[^:>]*:?getlastmodified>/gi;

/** Latest getlastmodified value in a WebDAV PROPFIND listing, if any. */
export function listingLastModified(xml: string): Date | undefined {
  let latest: Date | undefined;
  for (const match of xml.matchAll(LAST_MODIFIED_RE)) {
    const parsed = new Date(match[1]!.trim());
    if (Number.isNaN(parsed.getTime())) continue;
    if (!latest || parsed.getTime() > latest.getTime()) latest = parsed;
  }
  return latest;
}

/** Whether the official month files are newer than the last finished import. */
export function monthNeedsRefresh(input: {
  latestMonth: string;
  importedMonth: string;
  listingModified?: Date | undefined;
  importedAt?: Date | undefined;
}): boolean {
  if (input.latestMonth > input.importedMonth) return true;
  if (input.latestMonth < input.importedMonth) return false;
  if (!input.listingModified || !input.importedAt) return false;
  return input.listingModified.getTime() > input.importedAt.getTime() + 60_000;
}

export function parseDailyCnpjRows(payload: unknown): DailyCnpjRow[] {
  const rows = Array.isArray(payload)
    ? payload
    : payload &&
        typeof payload === "object" &&
        Array.isArray((payload as { companies?: unknown }).companies)
      ? (payload as { companies: unknown[] }).companies
      : payload &&
          typeof payload === "object" &&
          Array.isArray((payload as { rows?: unknown }).rows)
        ? (payload as { rows: unknown[] }).rows
        : [];
  const out: DailyCnpjRow[] = [];
  const seen = new Set<string>();
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const cnpj = String(row.cnpj ?? row.legalIdentifier ?? "").replace(/\D/g, "");
    if (cnpj.length !== 14 || seen.has(cnpj)) continue;
    seen.add(cnpj);
    const legalName =
      typeof row.legalName === "string"
        ? row.legalName.trim()
        : typeof row.name === "string"
          ? row.name.trim()
          : undefined;
    const openedAt =
      typeof row.openedAt === "string"
        ? row.openedAt.slice(0, 10)
        : typeof row.abertura === "string"
          ? row.abertura.slice(0, 10)
          : undefined;
    out.push({
      cnpj,
      ...(legalName ? { legalName } : {}),
      ...(openedAt && /^\d{4}-\d{2}-\d{2}$/.test(openedAt) ? { openedAt } : {}),
      ...(typeof row.city === "string" ? { city: row.city } : {}),
      ...(typeof row.state === "string" ? { state: row.state } : {}),
      ...(typeof row.cnae === "string" ? { cnae: row.cnae } : {}),
      ...(typeof row.size === "string" ? { size: row.size } : {}),
      ...(typeof row.mei === "boolean" ? { mei: row.mei } : {}),
      ...(typeof row.capital === "number" ? { capital: row.capital } : {}),
    });
  }
  return out;
}

export function dailyCnpjSourceUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const url = env.ALTHIUS_CNPJ_DAILY_URL?.trim();
  return url || undefined;
}

export async function fetchDailyCnpjRows(input: {
  url?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
}): Promise<DailyCnpjRow[]> {
  const url = input.url ?? dailyCnpjSourceUrl(input.env);
  if (!url) return [];
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(url, {
    signal: input.signal,
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error(`cnpj_daily_${response.status}`);
  return parseDailyCnpjRows(await response.json());
}
