import { describe, expect, it } from "vitest";
import {
  planSenderQueue,
  type QueueSequence,
  type QueueStep,
  SEND_LIMITS,
  sendCategory,
  zonedInstant,
} from "./sequence-queue.js";
import { DEFAULT_SCHEDULE } from "./sequence-schedule.js";

// 2026-11-09 is a Monday. São Paulo is UTC-3 all year in these dates.
const at = (iso: string) => new Date(iso);
const local = (day: string, hhmm: string) => zonedInstant("America/Sao_Paulo", day, hhmm);

function step(order: number, over: Partial<QueueStep> = {}): QueueStep {
  return {
    id: `s${order}`,
    order,
    delayDays: order === 1 ? 0 : 2,
    category: "whatsapp",
    status: "pending",
    sentAt: null,
    ...over,
  };
}

function sequence(
  id: string,
  steps: QueueStep[],
  over: Partial<QueueSequence> = {},
): QueueSequence {
  return {
    id,
    approvedAt: at("2026-11-06T12:00:00.000Z"),
    schedule: { ...DEFAULT_SCHEDULE },
    steps,
    ...over,
  };
}

const plan = (
  sequences: QueueSequence[],
  now: string,
  history: { at: Date; category: ReturnType<typeof sendCategory> }[] = [],
) => planSenderQueue({ now: at(now), sequences, history });

describe("zonedInstant", () => {
  it("is the instant a wall clock reads in the zone", () => {
    expect(zonedInstant("America/Sao_Paulo", "2026-11-09", "09:30").toISOString()).toBe(
      "2026-11-09T12:30:00.000Z",
    );
  });
});

describe("sendCategory", () => {
  it("counts a LinkedIn connection request apart from a LinkedIn message", () => {
    expect(sendCategory("linkedin", "connection")).toBe("linkedin_invite");
    expect(sendCategory("linkedin", "connection_note")).toBe("linkedin_invite");
    expect(sendCategory("linkedin", "message")).toBe("linkedin_message");
    expect(sendCategory("whatsapp", "message")).toBe("whatsapp");
    expect(sendCategory("email", "message")).toBe("email");
  });
});

describe("planSenderQueue: one sequence", () => {
  it("sends the first step now, inside the window, and the next ones on the sequence's own sending days", () => {
    // Monday 10:00 in São Paulo.
    const { steps } = plan(
      [sequence("a", [step(1), step(2), step(3)])],
      "2026-11-09T13:00:00.000Z",
    );
    expect(steps.get("s1")?.scheduledAt?.toISOString()).toBe("2026-11-09T13:00:00.000Z");
    // Two sending days later is Wednesday, at the start of the window.
    expect(steps.get("s2")?.scheduledAt?.toISOString()).toBe(
      local("2026-11-11", "09:00").toISOString(),
    );
    expect(steps.get("s3")?.scheduledAt?.toISOString()).toBe(
      local("2026-11-13", "09:00").toISOString(),
    );
  });

  it("counts Sunday as a sending day when the sequence sends on Sunday, and skips the Sunday that is a holiday", () => {
    const schedule = { ...DEFAULT_SCHEDULE, days: [7] };
    const { steps } = plan([sequence("a", [step(1)], { schedule })], "2026-11-09T13:00:00.000Z");
    expect(steps.get("s1")?.scheduledAt?.toISOString()).toBe(
      local("2026-11-22", "09:00").toISOString(),
    );
    // Sunday the 15th is the Proclamação da República, so it is skipped.
    expect(steps.get("s1")?.reason).toBe("holiday");
    const open = plan([sequence("a", [step(1)], { schedule })], "2026-11-16T13:00:00.000Z");
    expect(open.steps.get("s1")?.scheduledAt?.toISOString()).toBe(
      local("2026-11-22", "09:00").toISOString(),
    );
  });

  it("waits for the window to open when it is early, and for tomorrow when it has closed", () => {
    const early = plan([sequence("a", [step(1)])], "2026-11-09T10:00:00.000Z"); // 07:00 local
    expect(early.steps.get("s1")?.scheduledAt?.toISOString()).toBe(
      local("2026-11-09", "09:00").toISOString(),
    );
    const late = plan([sequence("a", [step(1)])], "2026-11-09T21:00:00.000Z"); // 18:00 local
    expect(late.steps.get("s1")?.scheduledAt?.toISOString()).toBe(
      local("2026-11-10", "09:00").toISOString(),
    );
  });

  it("never plans a send in the night, even when the stored window reaches into it", () => {
    const schedule = { ...DEFAULT_SCHEDULE, windowStart: "03:00", windowEnd: "23:30" };
    const night = plan([sequence("a", [step(1)], { schedule })], "2026-11-09T05:00:00.000Z"); // 02:00 local
    expect(night.steps.get("s1")?.scheduledAt?.toISOString()).toBe(
      local("2026-11-09", "07:00").toISOString(),
    );
    const evening = plan([sequence("a", [step(1)], { schedule })], "2026-11-10T01:30:00.000Z"); // 22:30 local, Monday
    expect(evening.steps.get("s1")?.scheduledAt?.toISOString()).toBe(
      local("2026-11-10", "07:00").toISOString(),
    );
  });

  it("never plans a step in the past", () => {
    const { steps } = plan(
      [sequence("a", [step(1)], { approvedAt: at("2026-10-01T12:00:00.000Z") })],
      "2026-11-09T13:00:00.000Z",
    );
    expect(steps.get("s1")!.scheduledAt!.getTime()).toBeGreaterThanOrEqual(
      at("2026-11-09T13:00:00.000Z").getTime(),
    );
  });

  it("honors the sequence's own daily limit and the pause between its sends", () => {
    const schedule = { ...DEFAULT_SCHEDULE, dailyLimit: 2, intervalMinutes: 60 };
    const steps3 = [step(1), step(2, { delayDays: 0 }), step(3, { delayDays: 0 })];
    const { steps } = plan([sequence("a", steps3, { schedule })], "2026-11-09T13:00:00.000Z");
    const first = steps.get("s1")!.scheduledAt!;
    const second = steps.get("s2")!.scheduledAt!;
    expect(second.getTime() - first.getTime()).toBeGreaterThanOrEqual(60 * 60_000);
    // A third would be the third of the day: it goes to the next day.
    expect(steps.get("s3")?.scheduledAt?.toISOString()).toBe(
      local("2026-11-10", "09:00").toISOString(),
    );
    expect(steps.get("s3")?.reason).toBe("sequence_daily_limit");
  });

  it("is the same every time it is asked", () => {
    const sequences = [sequence("a", [step(1), step(2)]), sequence("b", [step(1, { id: "b1" })])];
    const now = "2026-11-09T13:00:00.000Z";
    const once = plan(sequences, now);
    const twice = plan(sequences, now);
    expect([...once.steps.entries()]).toEqual([...twice.steps.entries()]);
  });
});

describe("planSenderQueue: holidays", () => {
  // Friday November 20, 2026 is the Dia da Consciência Negra.
  const friday = "2026-11-20T13:00:00.000Z";

  it("waits for the next day that is not a holiday, and says which holiday it waited for", () => {
    const { steps } = plan([sequence("a", [step(1)], { approvedAt: at(friday) })], friday);
    const planned = steps.get("s1")!;
    expect(planned.scheduledAt?.toISOString()).toBe(local("2026-11-23", "09:00").toISOString());
    expect(planned.reason).toBe("holiday");
    expect(planned.detail).toBe("Dia da Consciência Negra");
  });

  it("sends on the holiday when the sequence says so, and tells that it is one", () => {
    const schedule = { ...DEFAULT_SCHEDULE, sendOnHolidays: true };
    const { steps } = plan(
      [sequence("a", [step(1)], { approvedAt: at(friday), schedule })],
      friday,
    );
    const planned = steps.get("s1")!;
    expect(planned.scheduledAt?.toISOString()).toBe(friday);
    expect(planned.reason).toBe("on_holiday");
    expect(planned.detail).toBe("Dia da Consciência Negra");
  });

  it("does not count a holiday as a sending day when it counts the wait between two steps", () => {
    // Step 1 goes out Wednesday November 18. Thursday 19 is the first sending day, Friday 20 is a holiday and does
    // not count, so the second is Monday 23.
    const wednesday = "2026-11-18T13:00:00.000Z";
    const { steps } = plan(
      [sequence("a", [step(1), step(2)], { approvedAt: at(wednesday) })],
      wednesday,
    );
    expect(steps.get("s2")?.scheduledAt?.toISOString()).toBe(
      local("2026-11-23", "09:00").toISOString(),
    );
  });

  it("treats Carnival, which is only an optional day off, as an ordinary day", () => {
    const carnival = "2026-02-16T13:00:00.000Z";
    const { steps } = plan([sequence("a", [step(1)], { approvedAt: at(carnival) })], carnival);
    expect(steps.get("s1")?.scheduledAt?.toISOString()).toBe(carnival);
    expect(steps.get("s1")?.reason).toBeNull();
  });
});

describe("planSenderQueue: one sender, several sequences", () => {
  const now = "2026-11-09T13:00:00.000Z";

  it("never puts two sends from the same account at the same moment", () => {
    const { steps } = plan(
      [
        sequence("a", [step(1, { id: "a1" })]),
        sequence("b", [step(1, { id: "b1" })], { approvedAt: at("2026-11-09T13:05:00.000Z") }),
        sequence("c", [step(1, { id: "c1" })], { approvedAt: at("2026-11-09T13:10:00.000Z") }),
      ],
      now,
    );
    const times = ["a1", "b1", "c1"].map((id) => steps.get(id)!.scheduledAt!.getTime());
    expect(new Set(times).size).toBe(3);
    const gap = SEND_LIMITS.whatsapp.minGapMinutes * 60_000;
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(gap);
    expect(times[2]! - times[1]!).toBeGreaterThanOrEqual(gap);
  });

  it("does not let an e-mail delay a WhatsApp message: each connected account has its own pause", () => {
    const { steps } = plan(
      [
        sequence("mail", [step(1, { id: "m1", category: "email" })]),
        sequence("chat", [step(1, { id: "w1" })], { approvedAt: at("2026-11-06T12:30:00.000Z") }),
      ],
      now,
    );
    expect(steps.get("m1")?.scheduledAt?.toISOString()).toBe(now);
    expect(steps.get("w1")?.scheduledAt?.toISOString()).toBe(now);
  });

  it("serves the older approval first", () => {
    const { steps } = plan(
      [
        sequence("new", [step(1, { id: "n1" })], { approvedAt: at("2026-11-09T12:59:00.000Z") }),
        sequence("old", [step(1, { id: "o1" })], { approvedAt: at("2026-11-08T12:00:00.000Z") }),
      ],
      now,
    );
    expect(steps.get("o1")!.scheduledAt!.getTime()).toBeLessThan(
      steps.get("n1")!.scheduledAt!.getTime(),
    );
  });

  it("varies the pause between sends, but only upward and the same way every time", () => {
    const sequences = Array.from({ length: 6 }, (_, index) =>
      sequence(`q${index}`, [step(1, { id: `q${index}-1` })], {
        approvedAt: at(`2026-11-09T12:0${index}:00.000Z`),
      }),
    );
    const times = [...plan(sequences, now).steps.values()]
      .map((planned) => planned.scheduledAt!.getTime())
      .sort((x, y) => x - y);
    const gaps = times.slice(1).map((time, index) => (time - times[index]!) / 60_000);
    const base = SEND_LIMITS.whatsapp.minGapMinutes;
    for (const gap of gaps) {
      expect(gap).toBeGreaterThanOrEqual(base);
      expect(gap).toBeLessThanOrEqual(Math.ceil(base * 1.5));
    }
  });

  it("pushes sends to the next day, saying why, when the account reached its limit for the day", () => {
    const history = Array.from({ length: SEND_LIMITS.whatsapp.daily }, (_, index) => ({
      at: at(`2026-11-09T1${index % 3}:${String(10 + (index % 40)).padStart(2, "0")}:00.000Z`),
      category: "whatsapp" as const,
    }));
    const result = plan([sequence("a", [step(1)])], "2026-11-09T16:00:00.000Z", history);
    const planned = result.steps.get("s1")!;
    expect(planned.scheduledAt?.toISOString()).toBe(local("2026-11-10", "09:00").toISOString());
    expect(planned.reason).toBe("daily_limit");
    expect(result.limitHits).toContainEqual({
      category: "whatsapp",
      scope: "day",
      day: "2026-11-09",
    });
  });

  it("holds LinkedIn connection requests to the week as well as the day", () => {
    const history = Array.from({ length: SEND_LIMITS.linkedin_invite.weekly! }, (_, index) => ({
      at: at(
        new Date(
          Date.UTC(2026, 10, 9, 13, 0) - (index % 6) * 86_400_000 - index * 60_000,
        ).toISOString(),
      ),
      category: "linkedin_invite" as const,
    }));
    const result = plan(
      [sequence("a", [step(1, { category: "linkedin_invite" })])],
      "2026-11-09T13:00:00.000Z",
      history,
    );
    const planned = result.steps.get("s1")!;
    expect(planned.reason).toMatch(/limit/);
    expect(planned.scheduledAt!.getTime()).toBeGreaterThan(
      at("2026-11-09T22:00:00.000Z").getTime(),
    );
    expect(result.limitHits.some((hit) => hit.category === "linkedin_invite")).toBe(true);
  });

  it("counts messages and connection requests of one LinkedIn account separately", () => {
    const history = Array.from({ length: SEND_LIMITS.linkedin_invite.daily }, (_, index) => ({
      at: at(`2026-11-09T1${index % 2}:${String(10 + index).padStart(2, "0")}:00.000Z`),
      category: "linkedin_invite" as const,
    }));
    const result = plan(
      [sequence("a", [step(1, { category: "linkedin_message" })])],
      "2026-11-09T16:00:00.000Z",
      history,
    );
    expect(result.steps.get("s1")?.reason).toBeNull();
    expect(result.steps.get("s1")?.scheduledAt?.toISOString()).not.toBeNull();
  });
});

describe("planSenderQueue: steps that cannot be planned", () => {
  const now = "2026-11-09T13:00:00.000Z";

  it("leaves a blocked step without a time and says why, and holds the steps after it", () => {
    const { steps } = plan(
      [sequence("a", [step(1, { blocked: { reason: "no_account" } }), step(2)])],
      now,
    );
    expect(steps.get("s1")).toMatchObject({ scheduledAt: null, reason: "no_account" });
    expect(steps.get("s2")).toMatchObject({ scheduledAt: null, reason: null });
  });

  it("does not hold other sequences back because one is blocked", () => {
    const { steps } = plan(
      [
        sequence("a", [step(1, { id: "a1", blocked: { reason: "no_contact" } })]),
        sequence("b", [step(1, { id: "b1" })]),
      ],
      now,
    );
    expect(steps.get("a1")?.scheduledAt).toBeNull();
    expect(steps.get("b1")?.scheduledAt?.toISOString()).toBe(now);
  });

  it("plans only what is still pending: sent steps are not in the answer", () => {
    const { steps } = plan(
      [
        sequence("a", [
          step(1, { status: "sent", sentAt: at("2026-11-09T12:00:00.000Z") }),
          step(2),
        ]),
      ],
      now,
    );
    expect(steps.has("s1")).toBe(false);
    expect(steps.has("s2")).toBe(true);
  });
});
