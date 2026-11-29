import type { OnboardingStatus, OnboardingTrack } from "@althius/contracts";
import {
  DISCOVERY_CREDITS_PER_COMPANY,
  nextOnboardingStep,
  ONBOARDING_FREE_COMPANIES,
} from "@althius/contracts";
import type { PrismaClient } from "./generated/prisma/client.js";
import { grantPlatformCredits } from "./platform-credits.js";

type ProgressDb = Pick<PrismaClient, "onboardingProgress"> &
  Partial<Pick<PrismaClient, "space" | "platformCreditEntry">>;

export type OnboardingProgressRow = {
  locale: "pt-BR" | "en";
  track: OnboardingTrack;
  status: OnboardingStatus;
  current: string | null;
  steps: Record<string, "done" | "skipped">;
};

function toRow(row: {
  locale: string;
  track: string;
  status: string;
  current: string | null;
  steps: unknown;
}): OnboardingProgressRow {
  const steps: Record<string, "done" | "skipped"> = {};
  if (row.steps && typeof row.steps === "object" && !Array.isArray(row.steps)) {
    for (const [key, value] of Object.entries(row.steps)) {
      if (value === "done" || value === "skipped") steps[key] = value;
    }
  }
  return {
    locale: row.locale === "en" ? "en" : "pt-BR",
    track: row.track === "member" ? "member" : "owner",
    status:
      row.status === "invited" || row.status === "done" || row.status === "skipped"
        ? row.status
        : "active",
    current: row.current,
    steps,
  };
}

export async function getOnboardingProgress(
  prisma: ProgressDb,
  spaceId: string,
  userId: string,
): Promise<OnboardingProgressRow | null> {
  const row = await prisma.onboardingProgress.findUnique({
    where: { spaceId_userId: { spaceId, userId } },
  });
  return row ? toRow(row) : null;
}

/**
 * Starts a person's onboarding once. A second call returns what is there, so two tabs opening at the same time cannot
 * start it twice: the one that lost the race reads the winner's row.
 */
export async function startOnboardingProgress(
  prisma: ProgressDb,
  input: {
    spaceId: string;
    userId: string;
    track: OnboardingTrack;
    status: OnboardingStatus;
    current: string | null;
    locale: "pt-BR" | "en";
  },
): Promise<{ row: OnboardingProgressRow; created: boolean }> {
  const { count } = await prisma.onboardingProgress.createMany({
    data: [
      {
        spaceId: input.spaceId,
        userId: input.userId,
        track: input.track,
        locale: input.locale,
        status: input.status,
        current: input.current,
        steps: {},
      },
    ],
    skipDuplicates: true,
  });
  const row = await getOnboardingProgress(prisma, input.spaceId, input.userId);
  if (!row) throw new Error("Onboarding progress is missing after it was started.");
  return { row, created: count > 0 };
}

/** Records how a step ended and moves on to `next`; with no next step the onboarding is done. */
export async function finishOnboardingStep(
  prisma: ProgressDb,
  input: {
    spaceId: string;
    userId: string;
    step: string;
    result: "done" | "skipped";
    next: string | null;
  },
): Promise<OnboardingProgressRow | null> {
  const current = await getOnboardingProgress(prisma, input.spaceId, input.userId);
  if (!current || current.status === "done" || current.status === "skipped") return current;
  const steps = { ...current.steps, [input.step]: input.result };
  const data = {
    steps,
    current: input.next,
    status: input.next ? ("active" as const) : ("done" as const),
  };
  await prisma.onboardingProgress.update({
    where: { spaceId_userId: { spaceId: input.spaceId, userId: input.userId } },
    data,
  });
  if (input.next === "discovery") await grantFreeCompanies(prisma, input.spaceId);
  return { ...current, ...data };
}

/** The person leaves the onboarding, or turns an offer down. */
export async function endOnboarding(
  prisma: ProgressDb,
  input: { spaceId: string; userId: string },
): Promise<void> {
  await prisma.onboardingProgress.updateMany({
    where: { spaceId: input.spaceId, userId: input.userId, status: { in: ["invited", "active"] } },
    data: { status: "skipped", current: null },
  });
}

/** Turns an offered tour into a running one, on its first step. */
export async function activateOnboarding(
  prisma: ProgressDb,
  input: { spaceId: string; userId: string; current: string | null },
): Promise<void> {
  await prisma.onboardingProgress.updateMany({
    where: { spaceId: input.spaceId, userId: input.userId, status: "invited" },
    data: { status: "active", current: input.current },
  });
}

/**
 * Something the person did on their own, such as giving the company's site, finishes the step it belongs to when that
 * is the step they are on. Anywhere else it changes nothing.
 */
export async function completeOnboardingStepIfCurrent(
  prisma: ProgressDb,
  input: { spaceId: string; userId: string; step: string },
): Promise<void> {
  const progress = await getOnboardingProgress(prisma, input.spaceId, input.userId);
  if (!progress || progress.status !== "active" || progress.current !== input.step) return;
  await finishOnboardingStep(prisma, {
    ...input,
    result: "done",
    next: nextOnboardingStep(progress.track, input.step),
  });
}

/**
 * The first companies are a gift: reaching the discovery step gives the workspace's organization the credits for
 * them, once. The same grant is a no-op the second time.
 */
async function grantFreeCompanies(prisma: ProgressDb, spaceId: string): Promise<void> {
  if (!prisma.space || !prisma.platformCreditEntry) return;
  const space = await prisma.space.findUnique({
    where: { id: spaceId },
    select: { organizationId: true },
  });
  if (!space) return;
  await grantPlatformCredits(
    prisma as unknown as Parameters<typeof grantPlatformCredits>[0],
    {
      organizationId: space.organizationId,
      credits: ONBOARDING_FREE_COMPANIES * DISCOVERY_CREDITS_PER_COMPANY,
      source: `onboarding:free-companies:${space.organizationId}`,
    },
    new Date(),
  );
}
