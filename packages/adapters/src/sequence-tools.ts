import { CreateSequenceInput, cadenceFor, SEND_LIMITS } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import { createSequence, listSequenceRows, previewApproval, toSequenceDto } from "@althius/db";
import type { AccountToolDeps } from "./account-tools.js";

type SequenceToolDeps = AccountToolDeps & { prisma: PrismaClient };

function inputError(error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return error.issues
    .map(({ path, message }) => (path.length ? `${path.join(".")}: ${message}` : message))
    .join("; ");
}

/** A bot proposes; a person approves. Nothing here activates a sequence. */
export async function sequencePropose(
  deps: SequenceToolDeps,
  input: {
    spaceId: string;
    accountId: string;
    name: string;
    steps: unknown;
    createdByBotId?: string | undefined;
    createdByUserId: string;
    shortOnPurpose?: boolean;
  },
) {
  const parsed = CreateSequenceInput.safeParse({
    accountId: input.accountId,
    name: input.name,
    steps: input.steps,
  });
  if (!parsed.success) return { error: inputError(parsed.error) };

  const account = await deps.prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId: input.spaceId, archivedAt: null },
    select: { name: true, segment: true },
  });
  if (account) {
    const contacts =
      (await deps.prisma.targetContact
        ?.findMany?.({
          where: { accountId: input.accountId, spaceId: input.spaceId },
          select: { email: true, phone: true, linkedinUrl: true },
        })
        .catch(() => [])) ?? [];
    const usable =
      contacts.length > 0
        ? {
            email: contacts.some((c) => Boolean(c.email)),
            whatsapp: contacts.some((c) => Boolean(c.phone)),
            linkedin: contacts.some((c) => Boolean(c.linkedinUrl)),
          }
        : { email: true, whatsapp: true, linkedin: true };
    const plan = cadenceFor({
      segment: account.segment,
      name: account.name,
      usable,
    });
    if (parsed.data.steps.length < plan.minSteps && input.shortOnPurpose !== true) {
      return {
        error: `A sequence for this kind of company needs at least ${plan.minSteps} steps. Use the recommended cadence and write each step.`,
        recommended: plan.steps,
      };
    }
  }

  const result = await createSequence(deps.prisma, input.spaceId, parsed.data, {
    createdByBotId: input.createdByBotId ?? null,
    createdByUserId: input.createdByUserId,
  });
  if (!result.ok) return { error: result.error };
  await deps.onAccountChange?.(input.spaceId);

  const sequence = toSequenceDto(result.value);

  let scheduleAdvice:
    | {
        startsOn: string;
        startsNow: boolean;
        pushesOtherSequences: number;
        maxPushedDays: number;
        limitHits: Array<{ category: string; scope: "day" | "week"; day: string; limit: number }>;
        busiest: Array<{ name: string; accountName: string; pendingSteps: number }>;
        guidance: string;
      }
    | undefined;

  try {
    const preview = await previewApproval(deps.prisma, {
      spaceId: input.spaceId,
      userId: input.createdByUserId,
      sequenceId: result.value.id,
      now: new Date(),
    });
    if (preview) {
      const startsOn = preview.startAt.toISOString();
      const nowIso = new Date().toISOString().slice(0, 10);
      const startsNow = startsOn.slice(0, 10) === nowIso;
      const pushesOtherSequences = preview.projection.pushed.length;
      const maxPushedDays = preview.projection.pushed.reduce((max, p) => Math.max(max, p.days), 0);
      const limitHits = preview.projection.limitHits.map((hit) => {
        const lim = SEND_LIMITS[hit.category];
        const limitValue = hit.scope === "week" ? (lim.weekly ?? lim.daily) : lim.daily;
        return {
          category: hit.category,
          scope: hit.scope,
          day: hit.day,
          limit: limitValue,
        };
      });
      const busiest = preview.others.map((o) => ({
        name: o.name,
        accountName: o.accountName,
        pendingSteps: o.pendingSteps,
      }));

      let guidance: string;
      if (pushesOtherSequences === 0 && limitHits.length === 0) {
        guidance =
          "Nothing to warn about: approving now keeps the person within the sending limits.";
      } else {
        const nStr = String(pushesOtherSequences);
        const dStr = String(maxPushedDays);
        const firstHit = limitHits[0];
        const xStr = firstHit ? `${firstHit.category} (${firstHit.limit})` : "platform limit";
        const yStr = firstHit ? firstHit.day : "the scheduled day";
        guidance = `Before the person approves, tell them in natural language, briefly: approving now would move ${nStr} steps of their other sequences by up to ${dStr} days and/or exceed the daily limit of ${xStr} on day ${yStr}. The app will start this sequence on ${startsOn} so the older ones are not affected. If they would rather start now, they can pause or end one of the busiest sequences listed in busiest. Do not mention internal names or ids.`;
      }

      scheduleAdvice = {
        startsOn,
        startsNow,
        pushesOtherSequences,
        maxPushedDays,
        limitHits,
        busiest,
        guidance,
      };
    }
  } catch {
    // Falha em previewApproval não derruba a proposta.
  }

  return {
    sequence,
    ...(scheduleAdvice ? { scheduleAdvice } : {}),
  };
}

export async function sequenceList(
  deps: SequenceToolDeps,
  input: { spaceId: string; accountId: string },
) {
  if (!input.accountId.trim()) return { error: "accountId is required." };
  const account = await deps.prisma.targetAccount.findFirst({
    where: { id: input.accountId, spaceId: input.spaceId },
    select: { id: true },
  });
  if (!account) return { error: "Account not found." };
  const rows = await listSequenceRows(deps.prisma, input.spaceId, { accountId: input.accountId });
  return { sequences: rows.map(toSequenceDto) };
}
