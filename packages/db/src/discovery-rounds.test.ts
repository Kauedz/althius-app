import { CreateRoundInput } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import {
  claimDueRounds,
  createRound,
  deleteRound,
  finishRound,
  ROUND_LEASE_MS,
  requestRoundRun,
  toRoundDto,
  updateRound,
} from "./discovery-rounds.js";

type Row = Record<string, unknown>;

/** The subset of Prisma `where` the module uses: equality, `lt`, `lte`, `not`, `OR` and `AND`. */
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, want]) => {
    if (key === "OR") return (want as Row[]).some((branch) => matches(row, branch));
    if (key === "AND") return (want as Row[]).every((branch) => matches(row, branch));
    const have = row[key];
    if (want && typeof want === "object" && !(want instanceof Date)) {
      const ops = want as Record<string, unknown>;
      if ("lt" in ops) return have instanceof Date && have < (ops.lt as Date);
      if ("lte" in ops) return have instanceof Date && have <= (ops.lte as Date);
      if ("not" in ops) return have !== ops.not;
    }
    return have === want;
  });
}

function setup() {
  const rows: Row[] = [];
  let counter = 0;
  const discoveryRound = {
    create: async ({ data }: { data: Row }) => {
      const row = {
        id: `round-${++counter}`,
        createdAt: new Date("2026-11-06T12:00:00Z"),
        criteria: {},
        frequency: "manual",
        maxResults: 10,
        enabled: false,
        nextRunAt: null,
        runRequestedAt: null,
        leaseUntil: null,
        lastRunAt: null,
        lastRunStatus: null,
        lastRunFound: 0,
        createdByBotId: null,
        ...data,
      };
      rows.push(row);
      return row;
    },
    findFirst: async ({ where }: { where: Row }) => rows.find((row) => matches(row, where)) ?? null,
    findMany: async ({ where, take }: { where: Row; take?: number }) =>
      rows.filter((row) => matches(row, where)).slice(0, take),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const found = rows.filter((row) => matches(row, where));
      for (const row of found) Object.assign(row, data);
      return { count: found.length };
    },
    deleteMany: async ({ where }: { where: Row }) => {
      const kept = rows.filter((row) => !matches(row, where));
      const count = rows.length - kept.length;
      rows.splice(0, rows.length, ...kept);
      return { count };
    },
  };
  return { db: { discoveryRound } as never, rows };
}

const T0 = new Date("2026-11-06T12:00:00.000Z");
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);
const input = (over: Record<string, unknown> = {}) =>
  CreateRoundInput.parse({ name: "Logística PE", criteria: { query: "transportadoras" }, ...over });

describe("creating a round", () => {
  it("starts off and waiting when it is a draft, and runs at once when it is scheduled and on", async () => {
    const { db, rows } = setup();
    await createRound(db, "ws", input(), { createdByBotId: "bot-1" }, T0);
    await createRound(db, "ws", input({ frequency: "daily", enabled: true }), {}, T0);
    expect(rows[0]).toMatchObject({ enabled: false, nextRunAt: null, createdByBotId: "bot-1" });
    expect(rows[1]).toMatchObject({ enabled: true, nextRunAt: T0 });
  });

  it("does not schedule a manual round even when it is on", async () => {
    const { db, rows } = setup();
    await createRound(db, "ws", input({ enabled: true }), {}, T0);
    expect(rows[0]?.nextRunAt).toBeNull();
  });
});

describe("changing a round", () => {
  it("sets the next run when it is turned on, and clears it when it is turned off", async () => {
    const { db, rows } = setup();
    await createRound(db, "ws", input({ frequency: "daily" }), {}, T0);
    await updateRound(db, "ws", { id: "round-1", enabled: true }, T0);
    expect(rows[0]?.nextRunAt).toEqual(T0);
    await updateRound(db, "ws", { id: "round-1", enabled: false }, T0);
    expect(rows[0]?.nextRunAt).toBeNull();
  });

  it("keeps the next run when only the name changes", async () => {
    const { db, rows } = setup();
    await createRound(db, "ws", input({ frequency: "daily", enabled: true }), {}, T0);
    rows[0]!.nextRunAt = minutes(90);
    await updateRound(db, "ws", { id: "round-1", name: "Outro nome" }, T0);
    expect(rows[0]).toMatchObject({ name: "Outro nome", nextRunAt: minutes(90) });
  });

  it("does not touch another workspace's round", async () => {
    const { db } = setup();
    await createRound(db, "ws", input(), {}, T0);
    expect(await updateRound(db, "other", { id: "round-1", name: "x" }, T0)).toBeNull();
    expect(await deleteRound(db, "other", "round-1")).toBe(false);
    expect(await requestRoundRun(db, "other", "round-1", T0)).toBeNull();
    expect(await deleteRound(db, "ws", "round-1")).toBe(true);
  });
});

describe("which rounds are due", () => {
  it("takes only a round someone asked to run, never automatically by enabled/schedule", async () => {
    const { db } = setup();
    await createRound(db, "ws", input({ frequency: "daily", enabled: true }), {}, T0);
    await createRound(
      db,
      "ws",
      input({ name: "future", frequency: "daily", enabled: true }),
      {},
      minutes(600),
    );
    await createRound(db, "ws", input({ name: "draft" }), {}, T0);
    await requestRoundRun(db, "ws", "round-3", T0);
    const claimed = await claimDueRounds(db, minutes(5));
    expect(claimed.map((row) => row.id)).toEqual(["round-3"]);
  });

  it("does not take a round automatically even if enabled and past nextRunAt", async () => {
    const { db } = setup();
    await createRound(db, "ws", input({ frequency: "daily", enabled: true }), {}, T0);
    expect(await claimDueRounds(db, minutes(5))).toHaveLength(0);
  });

  it("holds a round while one worker runs it, so a second worker leaves it alone", async () => {
    const { db } = setup();
    await createRound(db, "ws", input({ frequency: "daily", enabled: true }), {}, T0);
    await requestRoundRun(db, "ws", "round-1", T0);
    expect(await claimDueRounds(db, minutes(1))).toHaveLength(1);
    expect(await claimDueRounds(db, minutes(2))).toHaveLength(0);
  });

  it("takes the round again when a worker died and its hold ran out", async () => {
    const { db } = setup();
    await createRound(db, "ws", input({ frequency: "daily", enabled: true }), {}, T0);
    await requestRoundRun(db, "ws", "round-1", T0);
    await claimDueRounds(db, minutes(1));
    const later = new Date(minutes(1).getTime() + ROUND_LEASE_MS + 1000);
    expect(await claimDueRounds(db, later)).toHaveLength(1);
  });
});

describe("finishing a run", () => {
  it("records how it went, lets go of the hold and sets the next run of a scheduled round", async () => {
    const { db, rows } = setup();
    await createRound(db, "ws", input({ frequency: "twice_daily", enabled: true }), {}, T0);
    await requestRoundRun(db, "ws", "round-1", T0);
    const [row] = await claimDueRounds(db, minutes(1));
    await finishRound(db, row!, { status: "ok", found: 4 }, minutes(2));
    expect(rows[0]).toMatchObject({
      lastRunStatus: "ok",
      lastRunFound: 4,
      lastRunAt: minutes(2),
      runRequestedAt: null,
      leaseUntil: null,
      nextRunAt: new Date(minutes(2).getTime() + 12 * 3_600_000),
    });
  });

  it("leaves a manual round with no next run", async () => {
    const { db, rows } = setup();
    await createRound(db, "ws", input({ enabled: true }), {}, T0);
    await requestRoundRun(db, "ws", "round-1", T0);
    const [row] = await claimDueRounds(db, minutes(1));
    await finishRound(db, row!, { status: "empty", found: 0 }, minutes(2));
    expect(rows[0]).toMatchObject({ nextRunAt: null, lastRunStatus: "empty" });
  });
});

describe("what the screen gets", () => {
  it("shows a round whose stored criteria no longer parse as an empty search", () => {
    const dto = toRoundDto({
      id: "r",
      name: "Old",
      criteria: { nonsense: true },
      frequency: "weekly",
      maxResults: 10,
      enabled: true,
      nextRunAt: null,
      runRequestedAt: T0,
      lastRunAt: null,
      lastRunStatus: "whatever",
      lastRunFound: 0,
      createdByBotId: null,
      createdAt: T0,
    } as never);
    expect(dto).toMatchObject({
      criteria: { country: "BR" },
      frequency: "manual",
      lastRunStatus: null,
      runRequested: true,
    });
  });

  it("tells a search under way from one still waiting for its turn", () => {
    const row = {
      id: "r",
      name: "Logística",
      criteria: { query: "transportadoras", country: "BR" },
      frequency: "manual",
      maxResults: 10,
      enabled: false,
      nextRunAt: null,
      lastRunAt: null,
      lastRunStatus: null,
      lastRunFound: 0,
      createdByBotId: null,
      createdAt: T0,
    };
    const hold = new Date(Date.now() + 60_000);
    const expired = new Date(Date.now() - 60_000);
    expect(toRoundDto({ ...row, runRequestedAt: T0, leaseUntil: null } as never)).toMatchObject({
      runRequested: true,
      running: false,
    });
    expect(toRoundDto({ ...row, runRequestedAt: T0, leaseUntil: hold } as never)).toMatchObject({
      runRequested: true,
      running: true,
    });
    // A hold that ran out is a search nobody is working on: back to waiting.
    expect(toRoundDto({ ...row, runRequestedAt: T0, leaseUntil: expired } as never)).toMatchObject({
      runRequested: true,
      running: false,
    });
    expect(toRoundDto({ ...row, runRequestedAt: null, leaseUntil: hold } as never)).toMatchObject({
      runRequested: false,
      running: false,
    });
  });
});
