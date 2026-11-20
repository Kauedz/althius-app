import type { CompanySizeCode } from "@althius/contracts";
import { checkRoleCnaePlausibility, SIGNAL_DISCOVERY_RECIPES } from "@althius/core/signal-catalog";
import type { PrismaClient } from "@althius/db";

/** How long a confirmed search covers the retries and filter changes of the same request. */
export const SEARCH_APPROVAL_WINDOW_MS = 15 * 60_000;

const SIZE_CODES: readonly CompanySizeCode[] = ["mei", "me", "epp", "demais"];

/**
 * A size as the registry keeps it. A head-count range ("2-20", "2 a 20 funcionários") becomes the sizes that fit it:
 * up to 99 people is a micro or small company (ME/EPP), more is "demais". Words the registry does not know are dropped.
 */
export function registrySizesOf(raw: string): CompanySizeCode[] {
  const value = raw.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  if ((SIZE_CODES as readonly string[]).includes(value)) return [value as CompanySizeCode];
  if (/\bmei\b|microempreendedor/.test(value)) return ["mei"];
  if (/\bepp\b|pequen/.test(value)) return ["epp"];
  if (/\bme\b|micro/.test(value)) return ["me"];
  if (/\bdemais\b|grande|medi[ao]/.test(value) && !/\d/.test(value)) return ["demais"];
  const numbers = value.match(/\d+/g)?.map(Number) ?? [];
  if (numbers.length === 0) return [];
  return Math.max(...numbers) <= 99 ? ["me", "epp"] : ["demais"];
}

export type ShapedSearchArgs =
  | { args: Record<string, unknown> }
  | {
      error: string;
      stop?: boolean;
      reason?: string;
      guidance?: string;
      suggestions?: string[];
    };

/** Ads are read company by company: they are not a filter a search for new companies can apply yet. */
const ADS_SIGNAL = /an[uú]nci|\bads?\b|meta|facebook|instagram|google-ads|linkedin-ads/i;

/**
 * A search's arguments in the shape the search takes, before any card is shown: sizes the registry knows, and a signal
 * a discovery source can look for. A signal it cannot look for is refused here, so the person never confirms a search
 * that cannot run.
 */
export function shapeDiscoverySearchArgs(args: Record<string, unknown>): ShapedSearchArgs {
  let shaped = args;
  if (Array.isArray(args.sizes)) {
    const sizes = [...new Set(args.sizes.flatMap((size) => registrySizesOf(String(size))))];
    const { sizes: _sizes, ...rest } = args;
    shaped = sizes.length > 0 ? { ...rest, sizes } : rest;
  }
  const signal = typeof shaped.signal === "string" ? shaped.signal.trim() : undefined;
  if (signal && !(signal in SIGNAL_DISCOVERY_RECIPES)) {
    return {
      error: ADS_SIGNAL.test(signal)
        ? "Only Meta ads ('anuncios-meta') work as a discovery search filter; generic, Google, and LinkedIn ads are not a filter yet. Pass signal='anuncios-meta' to find active Meta advertisers, or search without it and check their ads afterward."
        : `This signal cannot be searched for. Use one of: ${Object.keys(SIGNAL_DISCOVERY_RECIPES).join(", ")}, or search without it.`,
    };
  }
  const stringsOf = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.flatMap((item) => (typeof item === "string" && item.trim() ? [item.trim()] : []))
      : [];
  const plausibility = checkRoleCnaePlausibility({
    signal,
    roles: stringsOf(shaped.jobRoles ?? shaped.roles),
    cnaes: stringsOf(shaped.cnaes ?? shaped.cnaeCodes),
    segment:
      typeof shaped.segment === "string"
        ? shaped.segment
        : typeof shaped.segmentId === "string"
          ? shaped.segmentId
          : undefined,
  });
  if (plausibility?.status === "implausible" && args.proceedDespiteImplausible !== true) {
    return {
      error:
        plausibility.message ??
        "This job title does not fit the selected CNAE. Choose another title or CNAE before searching.",
      stop: true,
      reason: plausibility.reason,
      guidance: plausibility.guidance,
      suggestions: plausibility.suggestions,
    };
  }
  return { args: shaped };
}

type ApprovalDb = {
  run: Pick<PrismaClient["run"], "findMany">;
  externalEffect: Pick<PrismaClient["externalEffect"], "findMany">;
};

const delivered = (result: unknown) =>
  Boolean(
    result &&
      typeof result === "object" &&
      typeof (result as { found?: unknown }).found === "number" &&
      (result as { found: number }).found > 0,
  );

/**
 * Whether the person already confirmed this request's search in this chat and it has delivered nothing yet: a retry, or
 * the same request with its filters changed, uses that confirmation instead of a new card. A search that delivered
 * companies closed its request, so the next one asks again. It never covers more companies than were confirmed.
 */
export async function confirmedSearchStillOpen(
  prisma: ApprovalDb,
  scope: { spaceId: string; threadId: string; userId: string },
  args: Record<string, unknown>,
  now: Date = new Date(),
): Promise<boolean> {
  const since = new Date(now.getTime() - SEARCH_APPROVAL_WINDOW_MS);
  const runs = await prisma.run.findMany({
    where: {
      spaceId: scope.spaceId,
      threadId: scope.threadId,
      userId: scope.userId,
      createdAt: { gte: since },
    },
    select: { id: true },
  });
  if (runs.length === 0) return false;
  const [latest] = await prisma.externalEffect.findMany({
    where: {
      spaceId: scope.spaceId,
      runId: { in: runs.map((run) => run.id) },
      kind: "discovery_search",
      // Past its card: allowed by the person (or by their click), whatever happened next.
      status: { in: ["approved", "executing", "completed", "uncertain"] },
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
    select: { request: true, result: true },
    take: 1,
  });
  if (!latest || delivered(latest.result)) return false;
  const confirmed = Number((latest.request as { exactCount?: unknown } | null)?.exactCount ?? 0);
  const asked = Number(args.exactCount ?? 10);
  return Number.isFinite(asked) && asked > 0 && asked <= confirmed;
}
