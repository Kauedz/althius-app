import type {
  ImportPreviewRow,
  ImportReceitaMatch,
  ImportRow,
  PreviewImportAccountsOutput,
} from "@althius/contracts";
import { ACCOUNT_NAME_MAX_LENGTH, normalizeCnpj, normalizeDomain } from "@althius/contracts";
import { cnaeByCode } from "@althius/contracts/cnae-catalog";
import type { PrismaClient } from "./generated/prisma/client.js";
import { Prisma } from "./generated/prisma/client.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_LOOKUP_CAP = 100;

export type ReceitaLookupCandidate = {
  key: string;
  cnpj?: string | null;
  domain?: string | null;
  name?: string | null;
  state?: string | null;
};

export type ReceitaLookupHit = {
  match: ImportReceitaMatch;
  matchedBy: "cnpj" | "domain" | "name";
};

type RawReceitaRow = {
  cnpj: string;
  situation: string | null;
  tradeName: string | null;
  legalName: string | null;
  mainCnae: string | null;
  size: string | null;
  cityName: string | null;
  state: string | null;
  website: string | null;
  emailDomain: string | null;
  headOffice: boolean;
};

function toReceitaMatch(row: RawReceitaRow): ImportReceitaMatch {
  const cnae = row.mainCnae?.trim() || null;
  const cnaeInfo = cnae ? cnaeByCode(cnae) : undefined;
  const website = row.website?.trim() ? normalizeDomain(row.website) : null;
  const situation = row.situation?.trim() || "02";
  return {
    cnpj: row.cnpj,
    legalName: row.legalName?.trim() || null,
    tradeName: row.tradeName?.trim() || null,
    situation,
    active: situation === "02",
    cnae,
    cnaeText: cnaeInfo?.description ?? null,
    size: row.size?.trim() || null,
    city: row.cityName?.trim() || null,
    state: row.state?.trim() || null,
    website,
  };
}

function preferred(a: RawReceitaRow, b: RawReceitaRow): RawReceitaRow {
  if (a.situation === "02" && b.situation !== "02") return a;
  if (b.situation === "02" && a.situation !== "02") return b;
  if (a.headOffice && !b.headOffice) return a;
  if (b.headOffice && !a.headOffice) return b;
  return a;
}

/**
 * Correlates a batch of candidate companies against the local Receita / Descoberta database
 * in three deterministic tiers: exact CNPJ -> website/email domain -> exact legal/trade name (+ optional UF).
 * Degrades cleanly to an empty map if the optional Receita tables are not loaded.
 */
export async function lookupReceitaBatch(
  prisma: Pick<PrismaClient, "$queryRaw">,
  candidates: readonly ReceitaLookupCandidate[],
): Promise<Map<string, ReceitaLookupHit>> {
  const hits = new Map<string, ReceitaLookupHit>();
  if (candidates.length === 0 || typeof prisma.$queryRaw !== "function") return hits;

  // Tier 1: Exact 14-digit CNPJ batch lookup
  const cnpjs = [
    ...new Set(
      candidates
        .map((c) => (c.cnpj ? normalizeCnpj(c.cnpj) : null))
        .filter((v): v is string => Boolean(v)),
    ),
  ];
  if (cnpjs.length > 0) {
    try {
      const rows = await prisma.$queryRaw<RawReceitaRow[]>(Prisma.sql`
        SELECT
          e."cnpj", e."situation", e."tradeName", e."mainCnae", e."state", e."emailDomain", e."headOffice",
          c."legalName", c."size",
          ci."name" AS "cityName",
          en."website"
        FROM "cnpj_establishments" e
        LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
        LEFT JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
        LEFT JOIN "company_enrichments" en ON en."cnpj" = e."cnpj"
        WHERE e."cnpj" = ANY(${cnpjs}::text[])
      `);
      const byCnpj = new Map<string, RawReceitaRow>();
      for (const row of rows) {
        const prev = byCnpj.get(row.cnpj);
        byCnpj.set(row.cnpj, prev ? preferred(prev, row) : row);
      }
      for (const candidate of candidates) {
        const cnpj = candidate.cnpj ? normalizeCnpj(candidate.cnpj) : null;
        if (!cnpj) continue;
        const found = byCnpj.get(cnpj);
        if (found) {
          hits.set(candidate.key, { match: toReceitaMatch(found), matchedBy: "cnpj" });
        }
      }
    } catch {
      // Optional Receita tables unavailable in this environment; continue cleanly.
      return hits;
    }
  }

  // Tier 2: Normalized website / email domain batch lookup for remaining candidates
  const remainingForDomain = candidates.filter((c) => !hits.has(c.key) && c.domain);
  const domains = [
    ...new Set(
      remainingForDomain
        .map((c) => (c.domain ? normalizeDomain(c.domain) : null))
        .filter((v): v is string => Boolean(v)),
    ),
  ];
  if (domains.length > 0) {
    try {
      const rows = await prisma.$queryRaw<Array<RawReceitaRow & { matchedDomain: string | null }>>(
        Prisma.sql`
          SELECT
            e."cnpj", e."situation", e."tradeName", e."mainCnae", e."state", e."emailDomain", e."headOffice",
            c."legalName", c."size",
            ci."name" AS "cityName",
            en."website",
            COALESCE(
              NULLIF(lower(regexp_replace(coalesce(en."website", ''), '^https?://(www\\.)?|/.*$', '', 'g')), ''),
              lower(e."emailDomain")
            ) AS "matchedDomain"
          FROM "cnpj_establishments" e
          LEFT JOIN "cnpj_companies" c ON c."root" = e."root"
          LEFT JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
          LEFT JOIN "company_enrichments" en ON en."cnpj" = e."cnpj"
          WHERE lower(e."emailDomain") = ANY(${domains}::text[])
             OR lower(regexp_replace(coalesce(en."website", ''), '^https?://(www\\.)?|/.*$', '', 'g')) = ANY(${domains}::text[])
          LIMIT 500
        `,
      );
      const byDomain = new Map<string, RawReceitaRow>();
      for (const row of rows) {
        const key = row.matchedDomain?.trim().toLowerCase();
        if (!key) continue;
        const prev = byDomain.get(key);
        byDomain.set(key, prev ? preferred(prev, row) : row);
      }
      for (const candidate of remainingForDomain) {
        const domain = candidate.domain ? normalizeDomain(candidate.domain) : null;
        if (!domain) continue;
        const found = byDomain.get(domain);
        if (found) {
          hits.set(candidate.key, { match: toReceitaMatch(found), matchedBy: "domain" });
        }
      }
    } catch {
      // Ignore optional enrichment lookup failures.
    }
  }

  // Tier 3: Exact case-insensitive legalName / tradeName (+ optional UF) lookup (capped for speed)
  const remainingForName = candidates.filter((c) => !hits.has(c.key) && c.name?.trim());
  const uniqueNamePairs = new Map<string, { name: string; state: string | null }>();
  for (const candidate of remainingForName) {
    const trimmed = candidate.name?.trim();
    if (!trimmed) continue;
    const state = candidate.state?.trim().toUpperCase() || null;
    const pairKey = `${trimmed.toLowerCase()}|${state ?? ""}`;
    if (!uniqueNamePairs.has(pairKey) && uniqueNamePairs.size < NAME_LOOKUP_CAP) {
      uniqueNamePairs.set(pairKey, { name: trimmed, state });
    }
  }

  const byNamePair = new Map<string, RawReceitaRow>();
  for (const [pairKey, { name, state }] of uniqueNamePairs) {
    try {
      const stateClause = state ? Prisma.sql`AND e."state" = ${state}` : Prisma.empty;
      const rows = await prisma.$queryRaw<RawReceitaRow[]>(Prisma.sql`
        SELECT
          e."cnpj", e."situation", e."tradeName", e."mainCnae", e."state", e."emailDomain", e."headOffice",
          c."legalName", c."size",
          ci."name" AS "cityName",
          en."website"
        FROM "cnpj_establishments" e
        JOIN "cnpj_companies" c ON c."root" = e."root"
        LEFT JOIN "cnpj_cities" ci ON ci."code" = e."cityCode"
        LEFT JOIN "company_enrichments" en ON en."cnpj" = e."cnpj"
        WHERE (lower(c."legalName") = lower(${name}) OR lower(e."tradeName") = lower(${name}))
        ${stateClause}
        ORDER BY (e."situation" = '02') DESC, e."headOffice" DESC
        LIMIT 1
      `);
      if (rows[0]) {
        byNamePair.set(pairKey, rows[0]);
      }
    } catch {
      break;
    }
  }

  for (const candidate of remainingForName) {
    const trimmed = candidate.name?.trim();
    if (!trimmed) continue;
    const state = candidate.state?.trim().toUpperCase() || null;
    const pairKey = `${trimmed.toLowerCase()}|${state ?? ""}`;
    const found = byNamePair.get(pairKey);
    if (found) {
      hits.set(candidate.key, { match: toReceitaMatch(found), matchedBy: "name" });
    }
  }

  return hits;
}

function hydrateRowFromReceita(row: ImportRow, match: ImportReceitaMatch): ImportRow {
  return {
    ...row,
    cnpj: row.cnpj ? (normalizeCnpj(row.cnpj) ?? match.cnpj) : match.cnpj,
    ...(row.domain?.trim() ? {} : match.website ? { domain: match.website } : {}),
    ...(row.segment?.trim() ? {} : match.cnaeText ? { segment: match.cnaeText.slice(0, 120) } : {}),
    ...(row.city?.trim() ? {} : match.city ? { city: match.city } : {}),
    ...(row.state?.trim() ? {} : match.state ? { state: match.state } : {}),
    ...(row.size?.trim() ? {} : match.size ? { size: match.size } : {}),
  };
}

/**
 * Validates and correlates candidate import rows against both existing workspace accounts and
 * the local Receita / Descoberta database before writing anything.
 */
export async function previewImportAccounts(
  prisma: Pick<PrismaClient, "targetAccount" | "$queryRaw">,
  spaceId: string,
  rows: readonly ImportRow[],
): Promise<PreviewImportAccountsOutput> {
  const existingAccounts = await prisma.targetAccount.findMany({
    where: { spaceId },
    select: { id: true, name: true, domain: true, legalIdentifier: true },
  });

  const existingByCnpj = new Map<string, { id: string; name: string }>();
  const existingByDomain = new Map<string, { id: string; name: string }>();
  const existingByName = new Map<string, { id: string; name: string }>();
  for (const account of existingAccounts) {
    if (account.legalIdentifier) {
      existingByCnpj.set(account.legalIdentifier, { id: account.id, name: account.name });
    }
    if (account.domain) {
      existingByDomain.set(account.domain.toLowerCase(), { id: account.id, name: account.name });
    }
    existingByName.set(account.name.trim().toLowerCase(), { id: account.id, name: account.name });
  }

  type DraftValidation =
    | { ok: false; rowNum: number; row: ImportRow; reason: string }
    | {
        ok: true;
        rowNum: number;
        row: ImportRow;
        name: string;
        cnpj: string | null;
        domain: string | null;
        state: string | null;
        existing: { id: string; name: string } | null;
      };

  const drafts: DraftValidation[] = rows.map((row, idx) => {
    const rowNum = idx + 1;
    const name = row.name.trim();
    if (!name) return { ok: false, rowNum, row, reason: "Missing name" };
    if (name.length > ACCOUNT_NAME_MAX_LENGTH) {
      return { ok: false, rowNum, row, reason: "Name too long" };
    }
    const rawCnpj = row.cnpj?.trim();
    const cnpj = rawCnpj ? normalizeCnpj(rawCnpj) : null;
    if (rawCnpj && !cnpj) return { ok: false, rowNum, row, reason: "Invalid CNPJ" };

    const rawDomain = row.domain?.trim();
    const domain = rawDomain ? normalizeDomain(rawDomain) : null;
    if (rawDomain && !domain) return { ok: false, rowNum, row, reason: "Invalid website" };

    const contactName = row.contactName?.trim();
    const contactEmail = row.contactEmail?.trim().toLowerCase();
    if (contactName && contactName.length > 200) {
      return { ok: false, rowNum, row, reason: "Contact name too long" };
    }
    if (!contactName && (contactEmail || row.contactPhone?.trim() || row.contactRole?.trim())) {
      return { ok: false, rowNum, row, reason: "Contact without a name" };
    }
    if (contactEmail && !EMAIL.test(contactEmail)) {
      return { ok: false, rowNum, row, reason: "Invalid e-mail" };
    }

    const existing =
      (cnpj ? existingByCnpj.get(cnpj) : undefined) ??
      (domain ? existingByDomain.get(domain.toLowerCase()) : undefined) ??
      (!domain && !cnpj ? existingByName.get(name.toLowerCase()) : undefined) ??
      null;

    return {
      ok: true,
      rowNum,
      row,
      name,
      cnpj,
      domain,
      state: row.state?.trim().toUpperCase() || null,
      existing,
    };
  });

  const receitaCandidates: ReceitaLookupCandidate[] = drafts.flatMap((draft) =>
    draft.ok && !draft.existing
      ? [
          {
            key: String(draft.rowNum),
            cnpj: draft.cnpj,
            domain: draft.domain,
            name: draft.name,
            state: draft.state,
          },
        ]
      : [],
  );

  const receitaHits = await lookupReceitaBatch(prisma, receitaCandidates);

  const items: ImportPreviewRow[] = [];
  const summary = {
    total: rows.length,
    receitaActive: 0,
    receitaInactive: 0,
    existingAccounts: 0,
    notFoundReceita: 0,
    invalid: 0,
    contactsTotal: 0,
  };

  for (const draft of drafts) {
    const contactName = draft.row.contactName?.trim() || null;
    if (contactName) summary.contactsTotal += 1;

    if (!draft.ok) {
      summary.invalid += 1;
      items.push({
        row: draft.rowNum,
        inputName: draft.row.name.trim(),
        inputCnpj: draft.row.cnpj?.trim() || null,
        inputDomain: draft.row.domain?.trim() || null,
        inputState: draft.row.state?.trim() || null,
        contactName,
        status: "invalid",
        reason: draft.reason,
        matchedBy: null,
        existingAccountId: null,
        existingAccountName: null,
        receita: null,
        enrichedRow: draft.row,
      });
      continue;
    }

    if (draft.existing) {
      summary.existingAccounts += 1;
      items.push({
        row: draft.rowNum,
        inputName: draft.name,
        inputCnpj: draft.cnpj,
        inputDomain: draft.domain,
        inputState: draft.state,
        contactName,
        status: "existing_account",
        reason: null,
        matchedBy: "existing",
        existingAccountId: draft.existing.id,
        existingAccountName: draft.existing.name,
        receita: null,
        enrichedRow: draft.row,
      });
      continue;
    }

    const hit = receitaHits.get(String(draft.rowNum));
    if (hit) {
      const enrichedRow = hydrateRowFromReceita(draft.row, hit.match);
      if (hit.match.active) {
        summary.receitaActive += 1;
        items.push({
          row: draft.rowNum,
          inputName: draft.name,
          inputCnpj: draft.cnpj,
          inputDomain: draft.domain,
          inputState: draft.state,
          contactName,
          status: "receita_active",
          reason: null,
          matchedBy: hit.matchedBy,
          existingAccountId: null,
          existingAccountName: null,
          receita: hit.match,
          enrichedRow,
        });
      } else {
        summary.receitaInactive += 1;
        items.push({
          row: draft.rowNum,
          inputName: draft.name,
          inputCnpj: draft.cnpj,
          inputDomain: draft.domain,
          inputState: draft.state,
          contactName,
          status: "receita_inactive",
          reason: hit.match.situation ? `Situação cadastral ${hit.match.situation}` : "Inactive",
          matchedBy: hit.matchedBy,
          existingAccountId: null,
          existingAccountName: null,
          receita: hit.match,
          enrichedRow,
        });
      }
      continue;
    }

    summary.notFoundReceita += 1;
    items.push({
      row: draft.rowNum,
      inputName: draft.name,
      inputCnpj: draft.cnpj,
      inputDomain: draft.domain,
      inputState: draft.state,
      contactName,
      status: "not_found_receita",
      reason: null,
      matchedBy: null,
      existingAccountId: null,
      existingAccountName: null,
      receita: null,
      enrichedRow: draft.row,
    });
  }

  return { summary, items };
}
