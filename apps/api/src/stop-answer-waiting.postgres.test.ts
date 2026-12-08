import { randomUUID } from "node:crypto";
import type { Actor } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import {
  asSystem,
  createDb,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@althius/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThreadTarget } from "./thread-target.js";
import { sendThreadMessage, stopThreadRuns } from "./thread-target.js";

const databaseUrl = process.env.DATABASE_URL;
const enabled = process.env.VERIFY_DATABASE === "1" && Boolean(databaseUrl);

describe.skipIf(!enabled)("Stop with messages waiting (PostgreSQL)", () => {
  let prisma: PrismaClient;
  let system: PrismaClient;
  let close: () => Promise<void>;
  let actor: Actor;
  let botId: string;
  let threadId: string;
  const enqueue = vi.fn().mockResolvedValue(undefined);
  const notify = vi.fn().mockResolvedValue(undefined);

  beforeAll(() => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    system = asSystem(prisma);
    close = async () => {
      await prisma.$disconnect();
      await db.pool.end();
    };
  });
  beforeEach(async () => {
    vi.clearAllMocks();
    const identity = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(
        prisma,
        { provider: "test", address: `stop-waiting-${randomUUID()}` },
        { signupsEnabled: undefined, signupAllowlist: undefined },
      ),
    );
    ({ botId, threadId } = identity);
    actor = { spaceId: identity.spaceId, userId: identity.userId } as Actor;
  });
  afterEach(async () => {
    if (!actor) return;
    await system.messagingIdentity.deleteMany({ where: { userId: actor.userId } });
    await system.organization.deleteMany({ where: { id: actor.spaceId } });
    await system.user.deleteMany({ where: { id: actor.userId } });
  });
  afterAll(async () => {
    await close?.();
  });

  const target = () => ({ kind: "bot", botId, threadId, bot: { computer: null } }) as ThreadTarget;
  const deps = () => ({
    prisma,
    events: { notify } as never,
    jobs: { enqueue } as never,
    sandbox: {} as never,
  });
  const send = (text: string) =>
    runAsTenant(actor, () =>
      sendThreadMessage(deps(), actor, target(), { text, mentions: [], clientNonce: randomUUID() }),
    );

  async function busyRunWithWaitingMessage() {
    await send("Pesquise a Acme");
    const run = await system.run.findFirstOrThrow({
      where: { threadId, botId },
      orderBy: { createdAt: "asc" },
    });
    await system.run.update({
      where: { id: run.id },
      data: { status: "running", startedAt: new Date() },
    });
    await send("Na verdade, foque só no Brasil");
    const waiting = await system.steeringMessage.findMany({ where: { botId } });
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({ runId: run.id, claimedAt: null });
    return run.id;
  }

  it("answers the waiting message in a new reply when asked to", async () => {
    const stoppedRunId = await busyRunWithWaitingMessage();
    enqueue.mockClear();

    await runAsTenant(actor, () =>
      stopThreadRuns(deps(), actor, target(), { answerWaiting: true }),
    );

    const runs = await system.run.findMany({
      where: { threadId, botId },
      orderBy: { createdAt: "asc" },
    });
    expect(runs.find((run) => run.id === stoppedRunId)?.status).toBe("cancelled");
    const next = runs.find((run) => run.id !== stoppedRunId);
    expect(next).toMatchObject({ status: "queued", trigger: "follow_up" });
    const steering = await system.steeringMessage.findMany({ where: { botId } });
    expect(steering).toEqual([expect.objectContaining({ runId: next!.id, claimedAt: null })]);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it("drops the waiting message on a plain stop", async () => {
    await busyRunWithWaitingMessage();
    enqueue.mockClear();

    await runAsTenant(actor, () => stopThreadRuns(deps(), actor, target()));

    const runs = await system.run.findMany({ where: { threadId, botId } });
    expect(runs.every((run) => run.status === "cancelled")).toBe(true);
    expect(await system.steeringMessage.count({ where: { botId } })).toBe(0);
    expect(enqueue).not.toHaveBeenCalled();
  });
});
