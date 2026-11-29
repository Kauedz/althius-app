import type { Actor } from "@althius/contracts";
import { PRIMARY_BOT_SPAWN_KEY } from "@althius/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  progress: null as null | {
    track: "owner" | "member";
    status: "invited" | "active" | "done" | "skipped";
    locale: "pt-BR" | "en";
    current: string | null;
    steps: Record<string, "done" | "skipped">;
  },
  owner: true,
}));

vi.mock("@althius/db", () => ({
  IsolationError: class IsolationError extends Error {},
  isSpaceOwner: vi.fn(async () => db.owner),
  getOnboardingProgress: vi.fn(async () => db.progress),
  startOnboardingProgress: vi.fn(async (_p: unknown, input: Record<string, unknown>) => {
    if (db.progress) return { row: db.progress, created: false };
    db.progress = {
      track: input.track as "owner",
      status: input.status as "active",
      locale: input.locale as "en",
      current: input.current as string | null,
      steps: {},
    };
    return { row: db.progress, created: true };
  }),
  finishOnboardingStep: vi.fn(
    async (
      _p: unknown,
      input: { step: string; result: "done" | "skipped"; next: string | null },
    ) => {
      if (!db.progress) return null;
      db.progress = {
        ...db.progress,
        steps: { ...db.progress.steps, [input.step]: input.result },
        current: input.next,
        status: input.next ? "active" : "done",
      };
      return db.progress;
    },
  ),
  endOnboarding: vi.fn(async () => {
    if (db.progress) db.progress = { ...db.progress, status: "skipped", current: null };
  }),
  activateOnboarding: vi.fn(async (_p: unknown, input: { current: string | null }) => {
    if (db.progress) db.progress = { ...db.progress, status: "active", current: input.current };
  }),
  createThreadMessageInTransaction: vi.fn(async (_tx: unknown, input: { blocks: unknown[] }) => {
    posted.push(input.blocks);
    return { id: `m${posted.length}` };
  }),
  appendEventInTransaction: vi.fn(async () => ({ seq: 1 })),
}));
vi.mock("./mcp-assignments.js", () => ({ allowMcpServersForBot: vi.fn(async () => undefined) }));
vi.mock("./onboarding.js", () => ({ startMemberOnboarding: vi.fn(async () => undefined) }));

const posted: unknown[][] = [];

import { startMemberOnboarding } from "./onboarding.js";
import { answerOnboardingOption, beginOnboarding } from "./onboarding-flow.js";

const actor: Actor = { spaceId: "s", userId: "u", email: "a@b.c", isDeploymentOwner: false };
const orbe = { id: "bot-1", spawnKey: PRIMARY_BOT_SPAWN_KEY, name: "Orbe", thread: { id: "t-1" } };

function deps(options: { history?: number; hasOrbe?: boolean; pending?: unknown[] } = {}) {
  const tx = {
    $executeRaw: vi.fn(async () => 1),
    message: {
      findMany: vi.fn(async () => options.pending ?? []),
      update: vi.fn(async () => undefined),
    },
  };
  const createOrbe = vi.fn(async () => ({ id: "bot-1" }));
  let made = options.hasOrbe ?? true;
  const prisma = {
    bot: {
      findMany: vi.fn(async () => (made ? [orbe] : [])),
      findFirst: vi.fn(async () => orbe),
    },
    user: { findUnique: vi.fn(async () => ({ name: "Ana Souza" })) },
    message: { count: vi.fn(async () => options.history ?? 0) },
    $transaction: vi.fn(async (callback: (t: typeof tx) => unknown) => callback(tx)),
  };
  createOrbe.mockImplementation(async () => {
    made = true;
    return { id: "bot-1" };
  });
  return {
    value: {
      prisma,
      events: { notify: vi.fn(async () => undefined) },
      connectors: {},
      createOrbe,
    } as never,
    createOrbe,
  };
}

const texts = () =>
  posted.flatMap((blocks) =>
    (blocks as { kind: string; text?: string; question?: string }[]).map(
      (block) => block.text ?? block.question,
    ),
  );

beforeEach(() => {
  db.progress = null;
  db.owner = true;
  posted.length = 0;
  vi.clearAllMocks();
});

describe("beginOnboarding", () => {
  it("makes the Orbe when there is none and welcomes a new owner, asking whether to go on", async () => {
    const { value, createOrbe } = deps({ hasOrbe: false });
    const state = await beginOnboarding(value, actor, "pt-BR");
    expect(createOrbe).toHaveBeenCalledTimes(1);
    expect(state).toMatchObject({
      status: "active",
      track: "owner",
      current: "welcome",
      botId: "bot-1",
    });
    expect(texts()[0]).toContain("Oi, Ana!");
    expect(texts()[1]).toBe(
      "Primeiro eu preciso entender o seu negócio. Leva poucos minutos e você pode parar quando quiser.",
    );
  });

  it("asks an owner who already used the app before showing anything", async () => {
    const { value } = deps({ history: 12 });
    const state = await beginOnboarding(value, actor, "en");
    expect(state.status).toBe("invited");
    expect(texts()).toEqual([expect.stringContaining("Want to do that now?")]);
  });

  it("gives a new member the member onboarding and nothing to a member with history", async () => {
    db.owner = false;
    const fresh = deps();
    const done = await beginOnboarding(fresh.value, actor, "pt-BR");
    expect(startMemberOnboarding).toHaveBeenCalledTimes(1);
    expect(done).toMatchObject({ track: "member", status: "done" });

    db.progress = null;
    vi.mocked(startMemberOnboarding).mockClear();
    const old = deps({ history: 3 });
    const quiet = await beginOnboarding(old.value, actor, "pt-BR");
    expect(startMemberOnboarding).not.toHaveBeenCalled();
    expect(quiet.status).toBe("done");
  });

  it("says nothing the second time", async () => {
    const { value } = deps();
    await beginOnboarding(value, actor, "en");
    const before = posted.length;
    await beginOnboarding(value, actor, "en");
    expect(posted.length).toBe(before);
  });
});

describe("answerOnboardingOption", () => {
  const pendingChoice = (id: string) => [
    {
      id: "m0",
      blocks: [{ kind: "choice", question: "?", options: [{ id, letter: "A", label: "x" }] }],
    },
  ];

  it("leaves other choices to their own card", async () => {
    const { value } = deps();
    expect(await answerOnboardingOption(value, actor, "bot-1", "day")).toBe(false);
  });

  it("moves from the welcome to the site question when the person says go", async () => {
    db.progress = {
      track: "owner",
      status: "active",
      locale: "pt-BR",
      current: "welcome",
      steps: {},
    };
    const { value } = deps({ pending: pendingChoice("step:next:welcome") });
    expect(await answerOnboardingOption(value, actor, "bot-1", "step:next:welcome")).toBe(true);
    expect(db.progress).toMatchObject({ current: "site", steps: { welcome: "done" } });
    expect(texts().join(" ")).toContain("Qual é o site da sua empresa?");
  });

  it("goes on to the profile questions when there is no site", async () => {
    db.progress = {
      track: "owner",
      status: "active",
      locale: "pt-BR",
      current: "site",
      steps: { welcome: "done" },
    };
    const { value } = deps({ pending: pendingChoice("step:skip:site") });
    await answerOnboardingOption(value, actor, "bot-1", "step:skip:site");
    expect(db.progress).toMatchObject({ current: "icp", steps: { site: "skipped" } });
    expect(texts().join(" ")).toContain("o que a sua empresa vende?");
  });

  it("leaves the onboarding on Not now, and starts it from the offer", async () => {
    db.progress = { track: "owner", status: "invited", locale: "en", current: null, steps: {} };
    const left = deps({ pending: pendingChoice("step:later") });
    await answerOnboardingOption(left.value, actor, "bot-1", "step:later");
    expect(db.progress?.status).toBe("skipped");

    db.progress = { track: "owner", status: "invited", locale: "en", current: null, steps: {} };
    posted.length = 0;
    const started = deps({ pending: pendingChoice("step:start") });
    await answerOnboardingOption(started.value, actor, "bot-1", "step:start");
    expect(db.progress).toMatchObject({ status: "active", current: "welcome" });
    // The offer already greeted, so the welcome after it does not greet again.
    expect(texts()[0]).toContain("Great!");
    expect(texts()[0]).not.toContain("I'm Orbe");
  });

  it("ignores an answer to a card that was already answered", async () => {
    db.progress = { track: "owner", status: "active", locale: "en", current: "site", steps: {} };
    const { value } = deps({ pending: [] });
    await answerOnboardingOption(value, actor, "bot-1", "step:skip:site");
    expect(db.progress?.current).toBe("site");
    expect(posted).toEqual([]);
  });
});
