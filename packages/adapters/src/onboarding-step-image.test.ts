import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  result: {} as unknown,
  published: [] as unknown[],
}));

vi.mock("./company-profile-tools.js", () => ({
  companyProfileSet: vi.fn(async () => state.result),
  onboardingStepDone: vi.fn(async () => state.result),
}));
vi.mock("./run-messages.js", async (original) => ({
  ...(await original<typeof import("./run-messages.js")>()),
  publishMessage: vi.fn(async (_deps: unknown, _run: unknown, _role: string, blocks: unknown) => {
    state.published.push(blocks);
  }),
}));

import { taskTools } from "./run-tools-tasks.js";

const ctx = {
  deps: { prisma: {}, memory: {} },
  run: { spaceId: "s", userId: "u" },
  bot: { spawnKey: "onboarding:first" },
  runId: "r",
  thread: { id: "t" },
  context: {},
} as never;

async function call(tool: "onboarding_step" | "company_profile_set") {
  const finish = vi.fn(async (value: unknown) => value);
  const returned = await taskTools[tool]!(ctx, { name: tool, args: {}, finish } as never);
  return { returned, finish };
}

beforeEach(() => {
  state.published = [];
});

describe("the picture of the step the onboarding moves to", () => {
  it("is shown before the explanation when the next step has one", async () => {
    state.result = { ok: true, nextStep: { step: "accounts", instructions: "x" } };
    const { returned } = await call("onboarding_step");
    expect(state.published).toEqual([[{ kind: "guide_image", step: "accounts" }]]);
    expect(returned).toEqual(state.result);
  });

  it("also follows the profile when it finishes and discovery begins", async () => {
    state.result = { ok: true, percent: 100, nextStep: { step: "discovery", instructions: "x" } };
    await call("company_profile_set");
    expect(state.published).toEqual([[{ kind: "guide_image", step: "discovery" }]]);
  });

  it("is not shown when there is no next step, or the next step has no picture", async () => {
    state.result = { ok: true, finished: true };
    await call("onboarding_step");
    state.result = { ok: true, nextStep: { step: "welcome", instructions: "x" } };
    await call("onboarding_step");
    state.result = { error: "nope" };
    await call("company_profile_set");
    expect(state.published).toEqual([]);
  });
});
