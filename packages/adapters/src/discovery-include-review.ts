import type { PlatformCreditBalance } from "@althius/contracts";
import {
  CandidateProfileSchema,
  DISCOVERY_CREDITS_PER_COMPANY,
  isReviewCandidate,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import type { EnrichmentCredits } from "./enrichment-credits.js";

const ACTION = "discovery.search";

export async function includeReviewCandidate(
  prisma: PrismaClient,
  credits: EnrichmentCredits,
  input: { spaceId: string; userId: string; candidateId: string },
): Promise<
  { ok: true; charged: number } | { ok: false; error: string; balance?: PlatformCreditBalance }
> {
  const row = await prisma.discoveryCandidate.findFirst({
    where: { id: input.candidateId, spaceId: input.spaceId, status: "new" },
  });
  if (!row) return { ok: false, error: "Company not found." };
  if (!isReviewCandidate(row.profile)) {
    return { ok: false, error: "This company is not waiting for review." };
  }
  const organizationId = await credits.organizationOf(input.spaceId);
  const spent = await credits.spend({
    organizationId,
    credits: DISCOVERY_CREDITS_PER_COMPANY,
    action: ACTION,
    spaceId: input.spaceId,
    userId: input.userId,
    source: `discovery:include:${input.candidateId}`,
  });
  if (!spent.ok) {
    return {
      ok: false,
      error: "Not enough credits left to include this company.",
      ...("balance" in spent ? { balance: spent.balance } : {}),
    };
  }
  const profile = CandidateProfileSchema.safeParse(row.profile ?? {});
  const next = {
    ...(profile.success ? profile.data : {}),
    qualification: {
      ...((profile.success ? profile.data.qualification : undefined) ?? {}),
      bucket: "qualified" as const,
    },
  };
  await prisma.discoveryCandidate.update({
    where: { id: row.id },
    data: { profile: next },
  });
  return { ok: true, charged: DISCOVERY_CREDITS_PER_COMPANY };
}
