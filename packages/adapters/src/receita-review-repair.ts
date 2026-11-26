import type { CandidateProfile } from "@althius/contracts";
import {
  evaluateDiscoveryCondition,
  highReceitaMatch,
  mergeCandidateProfiles,
  receitaMatchPersisted,
  sanitizeCandidateProfile,
} from "@althius/contracts";
import { verifyDiscoveryRequirements } from "./discovery-verifiers.js";
import {
  cnpjEstablishmentsByCnpjs,
  type CnpjBaseResult,
  type PrismaClient,
} from "@althius/db";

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
  if (compactFound && compactLegal && (compactLegal.includes(compactFound) || compactFound.includes(compactLegal))) {
    return compactFound.length >= 6 || compactLegal.length >= 6;
  }
  const foundWords = new Set(words(name));
  if (foundWords.size === 0) return false;
  return [...words(row.legalName ?? ""), ...words(row.tradeName ?? "")].some((word) => foundWords.has(word));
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

export type ReceitaLookup = (cnpjs: string[]) => Promise<CnpjBaseResult[]>;

/**
 * Restores open "Para revisar" rows whose CNPJ is still a valid Receita match, without charging again.
 * Used after a persist bug dropped registryStatus, and at the start of requalify so a later search cannot leave them down.
 */
export async function repairReceitaReviewCandidates(
  prisma: PrismaClient,
  options: { spaceId?: string; lookup?: ReceitaLookup } = {},
): Promise<number> {
  const lookup = options.lookup ?? ((cnpjs) => cnpjEstablishmentsByCnpjs(prisma, cnpjs));
  const rows = await prisma.discoveryCandidate.findMany({
    where: {
      status: "new",
      ...(options.spaceId ? { spaceId: options.spaceId } : {}),
    },
    select: {
      id: true,
      spaceId: true,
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
    if (receitaMatchPersisted(profile, cnpj) && profile?.qualification?.bucket === "qualified") return false;
    const bucket = profile?.qualification?.bucket;
    return bucket === "review" || bucket === undefined || !receitaMatchPersisted(profile, cnpj);
  });
  if (pending.length === 0) return 0;

  const found = await lookup(pending.map((row) => row.legalIdentifier!));
  const byCnpj = new Map(found.map((row) => [row.cnpj, row]));
  let changed = 0;
  for (const row of pending) {
    const cnpj = row.legalIdentifier!.replace(/\D/g, "");
    const hit = byCnpj.get(cnpj) ?? byCnpj.get(row.legalIdentifier ?? "");
    if (!hit || !nameMatchesReceita(row.name, hit)) continue;
    const restored = mergeCandidateProfiles(row.profile, {
      ...registryProfileOf(hit),
      qualification: {
        bucket: "qualified",
        requirements: [
          { id: "cnpj", group: "cadastrais", state: "confirmado" },
        ],
      },
    });
    const location = (row.location ?? {}) as { city?: string; state?: string; country?: string };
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
      {},
    );
    let bucket = evaluateDiscoveryCondition({ requirements, allSignalsRequired: false });
    if (bucket === "rejected") continue;
    // A valid Receita CNPJ must not stay in review only because the stored profile had been wiped.
    if (bucket !== "qualified" && receitaMatchPersisted(restored, cnpj)) bucket = "qualified";
    const next = mergeCandidateProfiles(restored, { qualification: { bucket, requirements } });
    await prisma.discoveryCandidate.updateMany({
      where: { id: row.id, spaceId: row.spaceId, status: "new" },
      data: { profile: next ?? restored },
    });
    changed += 1;
  }
  return changed;
}
