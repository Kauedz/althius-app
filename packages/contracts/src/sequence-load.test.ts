import { describe, expect, it } from "vitest";
import { bestStart, projectCandidate } from "./sequence-load.js";
import type { QueueSequence, QueueStep } from "./sequence-queue.js";
import { DEFAULT_SCHEDULE } from "./sequence-schedule.js";

const at = (iso: string) => new Date(iso);

function makeStep(id: string, order: number, delayDays = 0): QueueStep {
  return {
    id,
    order,
    delayDays,
    category: "whatsapp",
    status: "pending",
    sentAt: null,
  };
}

function makeSequence(id: string, approvedAt: Date, steps: QueueStep[]): QueueSequence {
  return {
    id,
    approvedAt,
    schedule: { ...DEFAULT_SCHEDULE },
    steps,
  };
}

describe("sequence-load", () => {
  const now = at("2026-11-09T12:00:00.000Z"); // Monday 09:00 local time in America/Sao_Paulo

  it("(a) without old sequences, pushed is empty and dayOffset is 0", () => {
    const candidate = makeSequence("cand", now, [makeStep("c1", 1, 0)]);
    const projection = projectCandidate({
      now,
      sequences: [],
      history: [],
      candidate,
    });

    expect(projection.pushed).toEqual([]);
    expect(projection.limitHits).toEqual([]);
    expect(projection.firstSendAt).not.toBeNull();
    expect(projection.lastSendAt).not.toBeNull();

    const best = bestStart({
      now,
      sequences: [],
      history: [],
      candidate,
    });

    expect(best.dayOffset).toBe(0);
    expect(best.startAt).toEqual(now);
    expect(best.projection.pushed).toEqual([]);
  });

  it("(b) an old sequence pushed by candidate: projectCandidate records pushed, bestStart moves dayOffset > 0", () => {
    // History fills 29 out of 30 WhatsApp daily limit on Monday 2026-11-09
    const history = Array.from({ length: 29 }, (_, i) => ({
      at: at(`2026-11-09T12:0${i % 10}:00.000Z`),
      category: "whatsapp" as const,
    }));

    // seqOld is approved slightly after candidate's initial approvedAt (e.g. candidate 12:00, seqOld 12:01)
    // so candidate takes the 30th slot first, pushing seqOld to the next day
    const seqOld = makeSequence("seqOld", at("2026-11-09T12:01:00.000Z"), [
      makeStep("sOld1", 1, 0),
    ]);
    const candidate = makeSequence("cand", now, [makeStep("c1", 1, 0)]);

    const projection = projectCandidate({
      now,
      sequences: [seqOld],
      history,
      candidate,
    });

    // In base, seqOld took slot 30 on 2026-11-09.
    // With candidate (approved earlier), candidate takes slot 30, pushing seqOld to 2026-11-10.
    expect(projection.pushed.length).toBeGreaterThan(0);
    expect(projection.pushed[0]).toMatchObject({
      stepId: "sOld1",
      sequenceId: "seqOld",
    });

    const best = bestStart({
      now,
      sequences: [seqOld],
      history,
      candidate,
    });

    expect(best.dayOffset).toBeGreaterThan(0);
    expect(best.projection.pushed).toEqual([]);
  });

  it("(c) WhatsApp daily limit hit caused by candidate appears in limitHits", () => {
    // 29 sends already in history
    const history = Array.from({ length: 29 }, (_, i) => ({
      at: at(`2026-11-09T12:0${i % 10}:00.000Z`),
      category: "whatsapp" as const,
    }));

    // candidate has 2 steps on same day (order 1 and order 2 with delayDays: 0)
    const candidate = makeSequence("cand", now, [makeStep("c1", 1, 0), makeStep("c2", 2, 0)]);

    const projection = projectCandidate({
      now,
      sequences: [],
      history,
      candidate,
    });

    expect(projection.limitHits).toContainEqual(
      expect.objectContaining({
        category: "whatsapp",
        scope: "day",
        day: "2026-11-09",
      }),
    );
  });

  it("(d) same input always produces identical result", () => {
    const candidate = makeSequence("cand", now, [makeStep("c1", 1, 0)]);
    const input = {
      now,
      sequences: [],
      history: [],
      candidate,
    };

    const res1 = projectCandidate(input);
    const res2 = projectCandidate(input);
    expect(res1).toEqual(res2);

    const best1 = bestStart(input);
    const best2 = bestStart(input);
    expect(best1).toEqual(best2);
  });
});
