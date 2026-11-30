import {
  type CandidateCaveat,
  type CandidateProfile,
  caveatsForUnverifiedRequirements,
  type DiscoveryCriteria,
  evaluateDiscoveryCondition,
  highReceitaMatch,
  mergeCandidateProfiles,
  mergeCaveats,
  type RequirementResult,
  type ResultBucket,
  receitaMatchPersisted,
  sanitizeCandidateProfile,
} from "@althius/contracts";
import { type CnpjBaseResult, cnpjEstablishmentsByCnpjs, type PrismaClient } from "@althius/db";
import { verifyDiscoveryRequirements } from "./discovery-verifiers.js";

function compact(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, "");
}

function words(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3);
}

/** A candidate name that still corresponds to the legal or trade name in the Receita base. */
export function nameMatchesReceita(name: string, row: CnpjBaseResult): boolean {
  const compactFound = compact(name);
  const compactLegal = compact(row.legalName ?? "");
  const compactTrade = compact(row.tradeName ?? "");
  if (compactFound && (compactFound === compactLegal || compactFound === compactTrade)) return true;
  if (
    compactFound &&
    compactLegal &&
    (compactLegal.includes(compactFound) || compactFound.includes(compactLegal))
  ) {
    return compactFound.length >= 6 || compactLegal.length >= 6;
  }
  const foundWords = new Set(words(name));
  if (foundWords.size === 0) return false;
  return [...words(row.legalName ?? ""), ...words(row.tradeName ?? "")].some((word) =>
    foundWords.has(word),
  );
}

function registryProfileOf(row: CnpjBaseResult): CandidateProfile {
  return (
    sanitizeCandidateProfile({
      ...(row.phone ? { phone: row.phone } : {}),
      ...(row.mainCnae ? { cnae: { code: row.mainCnae, description: "" } } : {}),
      ...(row.openedAt ? { openedAt: row.openedAt } : {}),
      ...(row.capital !== null && row.capital !== undefined ? { capital: row.capital } : {}),
      ...(row.simples !== null && row.simples !== undefined ? { simples: row.simples } : {}),
      ...(row.mei !== null && row.mei !== undefined ? { mei: row.mei } : {}),
      branch: row.headOffice ? "matriz" : "filial",
      registryStatus: "ATIVA",
      match: highReceitaMatch(),
    }) ?? { registryStatus: "ATIVA", match: highReceitaMatch() }
  );
}

const UNVERIFIED_PREFIX = "unverified_";

function isUnverifiedCaveat(code: string | undefined, allowCnpj = false): boolean {
  if (!code || !code.startsWith(UNVERIFIED_PREFIX)) return false;
  return allowCnpj ? true : code !== "unverified_cnpj";
}

/** True when a required filter other than a now-confirmed CNPJ is still unverified. */
export function hasUnverifiedRequiredFilter(
  requirements: readonly RequirementResult[] | undefined,
  caveats: readonly CandidateCaveat[] | undefined,
  options: { receitaMatched?: boolean } = {},
): boolean {
  const receitaMatched = options.receitaMatched === true;
  const pending = (requirements ?? []).some(
    (item) => item.state === "nao_verificado" && !(receitaMatched && item.id === "cnpj"),
  );
  const flagged = (caveats ?? []).some((item) =>
    isUnverifiedCaveat(item.code, receitaMatched ? false : true),
  );
  return pending || flagged;
}

/**
 * Bucket after a Receita restore or requalify.
 * A valid CNPJ may confirm a previously unverified CNPJ, but it must not promote a company
 * while another required filter (abertura, nota, site, MEI, …) is still unverified.
 */
export function bucketAfterReceitaConfirmation(input: {
  requirements: readonly RequirementResult[];
  caveats?: readonly CandidateCaveat[] | undefined;
  receitaMatched: boolean;
}): ResultBucket {
  const evaluated = evaluateDiscoveryCondition({ requirements: input.requirements });
  if (evaluated === "rejected" || evaluated === "skipped") return evaluated;
  if (
    hasUnverifiedRequiredFilter(input.requirements, input.caveats, {
      receitaMatched: input.receitaMatched,
    })
  ) {
    return "review";
  }
  if (evaluated === "qualified") return "qualified";
  if (input.receitaMatched && !input.requirements.some((item) => item.state === "nao_verificado")) {
    return "qualified";
  }
  return "review";
}

export async function criteriaByRoundIds(
  prisma: PrismaClient,
  ids: string[],
): Promise<Map<string, DiscoveryCriteria>> {
  const out = new Map<string, DiscoveryCriteria>();
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return out;
  const findMany = (
    prisma as {
      discoveryRound?: {
        findMany?: (args: unknown) => Promise<{ id: string; criteria: unknown }[]>;
      };
    }
  ).discoveryRound?.findMany;
  if (!findMany) return out;
  const rows = await findMany({
    where: { id: { in: unique } },
    select: { id: true, criteria: true },
  }).catch(() => []);
  for (const row of rows ?? []) {
    if (row?.id && row.criteria && typeof row.criteria === "object") {
      out.set(row.id, row.criteria as DiscoveryCriteria);
    }
  }
  return out;
}

export type ReceitaLookup = (cnpjs: string[]) => Promise<CnpjBaseResult[]>;

/**
 * Restores open "Para revisar" rows whose CNPJ is still a valid Receita match, without charging again.
 * Used after a persist bug dropped registryStatus, and at the start of requalify so a later search cannot leave them down.
 */
export async function repairReceitaReviewCandidates(
  prisma: PrismaClient,
  options: { spaceId?: string; roundId?: string; lookup?: ReceitaLookup } = {},
): Promise<number> {
  const lookup = options.lookup ?? ((cnpjs) => cnpjEstablishmentsByCnpjs(prisma, cnpjs));
  const rows = await prisma.discoveryCandidate.findMany({
    where: {
      status: "new",
      ...(options.spaceId ? { spaceId: options.spaceId } : {}),
      ...(options.roundId ? { roundId: options.roundId } : {}),
    },
    select: {
      id: true,
      spaceId: true,
      roundId: true,
      name: true,
      domain: true,
      legalIdentifier: true,
      location: true,
      profile: true,
    },
  });
  const pending = rows.filter((row) => {
    const profile = sanitizeCandidateProfile(row.profile);
    const cnpj = row.legalIdentifier ?? "";
    if (cnpj.replace(/\D/g, "").length !== 14) return false;
    if (receitaMatchPersisted(profile, cnpj) && profile?.qualification?.bucket === "qualified")
      return false;
    const bucket = profile?.qualification?.bucket;
    return bucket === "review" || bucket === undefined || !receitaMatchPersisted(profile, cnpj);
  });
  if (pending.length === 0) return 0;

  const found = await lookup(pending.map((row) => row.legalIdentifier!));
  const byCnpj = new Map(found.map((row) => [row.cnpj, row]));
  const criteriaByRound = await criteriaByRoundIds(
    prisma,
    pending.map((row) => (row as { roundId?: string }).roundId ?? ""),
  );
  let changed = 0;
  for (const row of pending) {
    const cnpj = row.legalIdentifier!.replace(/\D/g, "");
    const hit = byCnpj.get(cnpj) ?? byCnpj.get(row.legalIdentifier ?? "");
    if (!hit || !nameMatchesReceita(row.name, hit)) continue;
    const restored = mergeCandidateProfiles(row.profile, registryProfileOf(hit));
    const location = (row.location ?? {}) as { city?: string; state?: string; country?: string };
    const criteria = criteriaByRound.get((row as { roundId?: string }).roundId ?? "") ?? {
      country: "BR",
    };
    const requirements = verifyDiscoveryRequirements(
      {
        name: row.name,
        cnpj,
        ...(row.domain ? { domain: row.domain } : {}),
        ...(location.city ? { city: location.city } : {}),
        ...(location.state ? { state: location.state } : {}),
        ...(location.country ? { country: location.country } : {}),
        profile: restored,
      },
      criteria,
    );
    const caveats = mergeCaveats(
      (restored?.caveats ?? []).filter((item) => item.code !== "unverified_cnpj"),
      caveatsForUnverifiedRequirements(requirements),
    );
    const receitaMatched = receitaMatchPersisted(restored, cnpj);
    const bucket = bucketAfterReceitaConfirmation({
      requirements,
      caveats,
      receitaMatched,
    });
    if (bucket === "rejected") continue;
    const next = mergeCandidateProfiles(restored, {
      ...(caveats ? { caveats } : {}),
      qualification: { bucket, requirements },
    });
    await prisma.discoveryCandidate.updateMany({
      where: { id: row.id, spaceId: row.spaceId, status: "new" },
      data: { profile: next ?? restored },
    });
    changed += 1;
  }
  return changed;
}
