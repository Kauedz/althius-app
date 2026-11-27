import {
  BrasilApiRegistry,
  candidateOfRegistry,
  defaultPostalCodes,
  FallbackRegistry,
  includeReviewCandidate,
  platformCreditsOf,
  ReceitaWsRegistry,
} from "@althius/adapters";
import {
  CreateRoundInput,
  discoveryCredits,
  LGPD_TERM_VERSION,
  normalizeCnpj,
  normalizePostalCode,
  UpdateRoundInput,
} from "@althius/contracts";
import {
  addCandidate,
  cnpjBaseStates,
  createRound,
  deleteRound,
  dismissCandidate,
  excludeCandidate,
  hasRememberedLgpd,
  isLgpdCovered,
  listCandidateRows,
  listExclusionRows,
  listRoundRows,
  locateCandidate,
  memberCreditAllowance,
  recordLgpdAcceptance,
  requestRoundRun,
  restoreExclusion,
  sendCandidateToAccounts,
  toCandidateDto,
  toExclusionDto,
  toRoundDto,
  updateRound,
} from "@althius/db";
import { ORPCError } from "@orpc/server";
import type { RouterContext } from "./context.js";

/** Enforces a member's optional monthly credit limit unless they explicitly confirmed going over it. */
export async function enforceMemberCreditAllowance(
  prisma: RouterContext["deps"]["prisma"],
  input: { spaceId: string; userId: string; cost: number; confirmOverLimit?: boolean | undefined },
): Promise<void> {
  if (input.cost <= 0 || input.confirmOverLimit || !prisma.platformCreditEntry) return;
  const allowance = await memberCreditAllowance(prisma, {
    spaceId: input.spaceId,
    userId: input.userId,
  }).catch(() => null);
  if (allowance?.remaining != null && input.cost > allowance.remaining) {
    throw new ORPCError("PRECONDITION_FAILED", {
      message: `Esta busca pode usar até ${input.cost} créditos e você tem ${allowance.remaining} de ${allowance.limit} no seu limite do mês. Confirme para passar do limite.`,
      data: {
        code: "member_credit_limit",
        limit: allowance.limit,
        used: allowance.used,
        remaining: allowance.remaining,
        cost: input.cost,
      },
    });
  }
}

/** Wakes the discovery worker (in-process when wired, plus Postgres LISTEN/NOTIFY + SSE). */
export async function wakeDiscoveryWorker(
  deps: RouterContext["deps"],
  spaceId: string,
): Promise<void> {
  const anyDeps = deps as unknown as {
    runDiscovery?: () => Promise<unknown>;
    reconcileDiscovery?: () => Promise<unknown>;
  };
  if (typeof anyDeps.runDiscovery === "function") {
    await anyDeps.runDiscovery().catch(() => undefined);
  } else if (typeof anyDeps.reconcileDiscovery === "function") {
    await anyDeps.reconcileDiscovery().catch(() => undefined);
  }
  if (
    typeof (deps.prisma as unknown as { $queryRawUnsafe?: unknown }).$queryRawUnsafe === "function"
  ) {
    await (
      deps.prisma as unknown as {
        $queryRawUnsafe(query: string, ...args: unknown[]): Promise<unknown>;
      }
    )
      .$queryRawUnsafe(
        "SELECT pg_notify($1, $2)",
        "althius_events",
        JSON.stringify({ topic: "discovery:run", payload: "" }),
      )
      .catch(() => undefined);
  }
  await deps.accountEvents?.notify(spaceId).catch(() => undefined);
}

/** Companies proposed to a workspace, and the term a person accepts before one of them becomes an account. */
export function discoveryRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });
  const postalCodes = () => deps.postalCodes ?? defaultPostalCodes();

  return {
    discovery: {
      list: authed.discovery.list.handler(async ({ context, input }) => {
        const rows = await listCandidateRows(deps.prisma, context.actor.spaceId, input.status);
        return rows.map(toCandidateDto);
      }),
      add: authed.discovery.add.handler(async ({ context, input }) => {
        const result = await addCandidate(deps.prisma, context.actor.spaceId, input, {
          source: "manual",
          createdByUserId: context.actor.userId,
        });
        if ("error" in result) throw refuse(result.error);
        return result;
      }),
      addByCnpj: authed.discovery.addByCnpj.handler(async ({ context, input }) => {
        const cnpj = normalizeCnpj(input.cnpj);
        if (!cnpj) throw refuse("Enter a valid CNPJ.");
        const registry = await (
          deps.companyRegistry ??
          new FallbackRegistry(new BrasilApiRegistry(), new ReceitaWsRegistry())
        )
          .lookup(cnpj)
          .catch(() => {
            throw new ORPCError("SERVICE_UNAVAILABLE", {
              message: "The company registry is unavailable. Try again.",
            });
          });
        if (!registry) throw refuse("No company found for this CNPJ.");
        const company = candidateOfRegistry(cnpj, registry);
        // The registry gives no point on the map; its CEP does. A CEP that fails leaves the company unplaced.
        const code = normalizePostalCode(company.location.postalCode ?? "");
        const point = code
          ? await postalCodes()
              .lookup(code)
              .catch(() => null)
          : null;
        const result = await addCandidate(
          deps.prisma,
          context.actor.spaceId,
          {
            ...company,
            location: {
              ...company.location,
              ...(point?.latitude !== undefined && point.longitude !== undefined
                ? { latitude: point.latitude, longitude: point.longitude }
                : {}),
            },
          },
          { source: "manual", createdByUserId: context.actor.userId },
        );
        if ("error" in result) throw refuse(result.error);
        return result;
      }),
      send: authed.discovery.send.handler(async ({ context, input }) => {
        const { spaceId, userId } = context.actor;
        // The term is enforced here, not only on the screen: without it nothing becomes an account.
        const accepted = await isLgpdCovered(deps.prisma, {
          spaceId,
          userId,
          kind: "discovery_send",
          version: LGPD_TERM_VERSION,
        });
        if (!accepted) {
          throw new ORPCError("FORBIDDEN", { message: "LGPD_ACCEPTANCE_REQUIRED" });
        }
        const result = await sendCandidateToAccounts(deps.prisma, spaceId, input.id, userId);
        if (!result.ok) throw refuse(result.error);
        await deps.accountEvents.notify(spaceId);
        return result.value;
      }),
      includeReview: authed.discovery.includeReview.handler(async ({ context, input }) => {
        const result = await includeReviewCandidate(deps.prisma, platformCreditsOf(deps.prisma), {
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
          candidateId: input.id,
        });
        if (!result.ok) throw refuse(result.error);
        return { ok: true as const, charged: result.charged };
      }),
      dismiss: authed.discovery.dismiss.handler(async ({ context, input }) => {
        const result = await dismissCandidate(
          deps.prisma,
          context.actor.spaceId,
          input.id,
          context.actor.userId,
        );
        if (!result.ok) throw refuse(result.error);
        return { ok: true as const };
      }),
      exclude: authed.discovery.exclude.handler(async ({ context, input }) => {
        const result = await excludeCandidate(
          deps.prisma,
          context.actor.spaceId,
          input.id,
          context.actor.userId,
        );
        if (!result.ok) throw refuse(result.error);
        return { ok: true as const };
      }),
      exclusions: authed.discovery.exclusions.handler(async ({ context }) => {
        const rows = await listExclusionRows(deps.prisma, context.actor.spaceId);
        return rows.map(toExclusionDto);
      }),
      locate: authed.discovery.locate.handler(async ({ context, input }) => {
        const code = normalizePostalCode(input.postalCode);
        if (!code) throw refuse("Enter a valid CEP with 8 digits.");
        const found = await postalCodes()
          .lookup(code)
          .catch(() => {
            throw new ORPCError("SERVICE_UNAVAILABLE", {
              message: "The postal code service is unavailable. Try again.",
            });
          });
        if (!found) throw refuse("No address found for this CEP.");
        const row = await locateCandidate(deps.prisma, context.actor.spaceId, input.id, found);
        if (!row) throw refuse("Candidate not found.");
        return toCandidateDto(row);
      }),
      registryBase: authed.discovery.registryBase.handler(async () => ({
        states: await cnpjBaseStates(deps.prisma),
      })),
      rounds: authed.discovery.rounds.handler(async ({ context }) => {
        const rows = await listRoundRows(deps.prisma, context.actor.spaceId);
        return rows.map(toRoundDto);
      }),
      createRound: authed.discovery.createRound.handler(async ({ context, input }) => {
        // Checked here as well, so a request that skipped the schema still gets the defaults and the rules.
        const parsed = CreateRoundInput.safeParse(input);
        if (!parsed.success) throw refuse(parsed.error.issues[0]?.message ?? "Invalid round.");
        const row = await createRound(deps.prisma, context.actor.spaceId, parsed.data, {
          createdByUserId: context.actor.userId,
        });
        return toRoundDto(row);
      }),
      runRound: authed.discovery.runRound.handler(async ({ context, input }) => {
        const existing = (await listRoundRows(deps.prisma, context.actor.spaceId)).find(
          (round) => round.id === input.id,
        );
        if (!existing) throw refuse("Round not found.");
        // What the search keeps sets its cost, so the cost is the one of this search.
        const cost = discoveryCredits({
          requested: existing.maxResults,
          criteria: toRoundDto(existing).criteria,
        }).estimate;
        // The person confirmed a cost on the screen: a run is never asked for at another one.
        if (input.credits !== cost) throw refuse(`A run costs ${cost} credits.`);
        await enforceMemberCreditAllowance(deps.prisma, {
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
          cost,
          confirmOverLimit: input.confirmOverLimit,
        });
        const row = await requestRoundRun(deps.prisma, context.actor.spaceId, input.id);
        if (!row) throw refuse("Round not found.");
        await wakeDiscoveryWorker(deps, context.actor.spaceId);
        const updated = await deps.prisma.discoveryRound.findFirst({
          where: { id: input.id, spaceId: context.actor.spaceId },
        });
        return toRoundDto(updated ?? row);
      }),
      updateRound: authed.discovery.updateRound.handler(async ({ context, input }) => {
        const parsed = UpdateRoundInput.safeParse(input);
        if (!parsed.success) throw refuse(parsed.error.issues[0]?.message ?? "Invalid round.");
        const row = await updateRound(deps.prisma, context.actor.spaceId, parsed.data);
        if (!row) throw refuse("Round not found.");
        return toRoundDto(row);
      }),
      deleteRound: authed.discovery.deleteRound.handler(async ({ context, input }) => {
        if (!(await deleteRound(deps.prisma, context.actor.spaceId, input.id))) {
          throw refuse("Round not found.");
        }
        return { ok: true as const };
      }),
      restoreExclusion: authed.discovery.restoreExclusion.handler(async ({ context, input }) => {
        const result = await restoreExclusion(deps.prisma, context.actor.spaceId, input.id);
        if (!result.ok) throw refuse(result.error);
        return { ok: true as const };
      }),
    },
    lgpd: {
      status: authed.lgpd.status.handler(async ({ context, input }) => ({
        kind: input.kind,
        version: LGPD_TERM_VERSION,
        accepted: await hasRememberedLgpd(deps.prisma, {
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
          kind: input.kind,
          version: LGPD_TERM_VERSION,
        }),
      })),
      accept: authed.lgpd.accept.handler(async ({ context, input }) => {
        await recordLgpdAcceptance(deps.prisma, {
          spaceId: context.actor.spaceId,
          userId: context.actor.userId,
          kind: input.kind,
          version: LGPD_TERM_VERSION,
          remember: input.remember,
        });
        return { kind: input.kind, version: LGPD_TERM_VERSION, accepted: input.remember };
      }),
    },
  };
}
