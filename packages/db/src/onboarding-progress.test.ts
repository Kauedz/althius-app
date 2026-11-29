import { describe, expect, it, vi } from "vitest";
import {
  completeOnboardingStepIfCurrent,
  endOnboarding,
  finishOnboardingStep,
  getOnboardingProgress,
  startOnboardingProgress,
} from "./onboarding-progress.js";

type Row = {
  track: string;
  status: string;
  locale: string;
  current: string | null;
  steps: unknown;
};

function fake(row: Row | null) {
  const state = { row };
  const onboardingProgress = {
    findUnique: vi.fn(async () => state.row),
    createMany: vi.fn(async ({ data }: { data: Row[] }) => {
      if (state.row) return { count: 0 };
      state.row = { ...data[0]! };
      return { count: 1 };
    }),
    update: vi.fn(async ({ data }: { data: Partial<Row> }) => {
      state.row = { ...state.row!, ...data };
    }),
    updateMany: vi.fn(async ({ data }: { data: Partial<Row> }) => {
      state.row = { ...state.row!, ...data };
      return { count: 1 };
    }),
  };
  return { prisma: { onboardingProgress } as never, state, onboardingProgress };
}

const ids = { spaceId: "s", userId: "u" };

describe("onboarding progress", () => {
  it("starts once: a second start reads the first one's row and does not create", async () => {
    const { prisma } = fake(null);
    const input = {
      ...ids,
      track: "owner" as const,
      status: "active" as const,
      current: "welcome",
      locale: "pt-BR" as const,
    };
    const first = await startOnboardingProgress(prisma, input);
    const second = await startOnboardingProgress(prisma, { ...input, current: "site" });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.row.current).toBe("welcome");
  });

  it("finishes a step and moves on, and is done after the last one", async () => {
    const { prisma, state } = fake({
      track: "owner",
      status: "active",
      locale: "en",
      current: "welcome",
      steps: {},
    });
    await finishOnboardingStep(prisma, { ...ids, step: "welcome", result: "done", next: "site" });
    expect(state.row).toMatchObject({
      current: "site",
      status: "active",
      steps: { welcome: "done" },
    });
    await finishOnboardingStep(prisma, { ...ids, step: "icp", result: "skipped", next: null });
    expect(state.row).toMatchObject({ current: null, status: "done" });
  });

  it("changes nothing once the person has left", async () => {
    const { prisma, onboardingProgress } = fake({
      track: "owner",
      status: "skipped",
      locale: "en",
      current: null,
      steps: {},
    });
    await finishOnboardingStep(prisma, { ...ids, step: "welcome", result: "done", next: "site" });
    expect(onboardingProgress.update).not.toHaveBeenCalled();
  });

  it("finishes the step the person is on from something they did, and only that step", async () => {
    const { prisma, state } = fake({
      track: "owner",
      status: "active",
      locale: "en",
      current: "site",
      steps: { welcome: "done" },
    });
    await completeOnboardingStepIfCurrent(prisma, { ...ids, step: "icp" });
    expect(state.row?.current).toBe("site");
    await completeOnboardingStepIfCurrent(prisma, { ...ids, step: "site" });
    expect(state.row).toMatchObject({ current: "icp", steps: { welcome: "done", site: "done" } });
  });

  it("reads unknown values as safe defaults and ends an offer", async () => {
    const { prisma, state } = fake({
      track: "weird",
      status: "weird",
      locale: "xx",
      current: null,
      steps: { a: "done", b: "nope" },
    });
    expect(await getOnboardingProgress(prisma, "s", "u")).toEqual({
      track: "owner",
      status: "active",
      locale: "pt-BR",
      current: null,
      steps: { a: "done" },
    });
    await endOnboarding(prisma, ids);
    expect(state.row).toMatchObject({ status: "skipped", current: null });
  });
});

describe("the free first companies", () => {
  it("are granted once, when the discovery step begins", async () => {
    const { prisma, state } = fake({
      track: "owner",
      status: "active",
      locale: "pt-BR",
      current: "icp",
      steps: {},
    });
    const create = vi.fn(async () => ({}));
    const full = {
      ...(prisma as object),
      space: { findUnique: vi.fn(async () => ({ organizationId: "org-1" })) },
      platformCreditEntry: { create },
    } as never;
    await finishOnboardingStep(full, { ...ids, step: "icp", result: "done", next: "discovery" });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: "org-1",
        kind: "grant",
        credits: 10,
        source: "onboarding:free-companies:org-1",
      }),
    });
    expect(state.row?.current).toBe("discovery");
    // Any other step grants nothing.
    await finishOnboardingStep(full, {
      ...ids,
      step: "discovery",
      result: "done",
      next: "accounts",
    });
    expect(create).toHaveBeenCalledTimes(1);
  });
});
