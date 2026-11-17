import { describe, expect, it } from "vitest";
import {
  addBusinessDays,
  CreateSequenceInput,
  nextStepOf,
  SequenceStepInput,
} from "./sequences.js";

// 2026-10-30 is a Friday and 2026-10-31 a Saturday.
const FRIDAY = "2026-10-30T12:00:00.000Z";
const step = (
  order: number,
  delayDays: number,
  status: "pending" | "sent" | "skipped" = "pending",
  sentAt: string | null = null,
) => ({ order, delayDays, status, sentAt });

describe("addBusinessDays", () => {
  it("adds business days, skipping the weekend", () => {
    expect(addBusinessDays(FRIDAY, 1)).toBe("2026-11-02T12:00:00.000Z");
    expect(addBusinessDays(FRIDAY, 3)).toBe("2026-11-04T12:00:00.000Z");
    expect(addBusinessDays(FRIDAY, 5)).toBe("2026-11-06T12:00:00.000Z");
  });

  it("counts from a weekend as if it were the next working day", () => {
    expect(addBusinessDays("2026-10-31T12:00:00.000Z", 1)).toBe("2026-11-02T12:00:00.000Z");
  });

  it("adds nothing for no wait", () => {
    expect(addBusinessDays(FRIDAY, 0)).toBe(FRIDAY);
  });
});

describe("nextStepOf", () => {
  it("makes the first step due at approval plus its wait", () => {
    expect(
      nextStepOf({ status: "active", approvedAt: FRIDAY, steps: [step(1, 0), step(2, 3)] }),
    ).toEqual({ order: 1, dueAt: FRIDAY });
    expect(nextStepOf({ status: "active", approvedAt: FRIDAY, steps: [step(1, 2)] })).toEqual({
      order: 1,
      dueAt: "2026-11-03T12:00:00.000Z",
    });
  });

  it("bases the next step on the last one sent", () => {
    expect(
      nextStepOf({
        status: "active",
        approvedAt: FRIDAY,
        steps: [step(1, 0, "sent", "2026-11-02T09:00:00.000Z"), step(2, 3)],
      }),
    ).toEqual({ order: 2, dueAt: "2026-11-05T09:00:00.000Z" });
  });

  it("has no next step unless active, approved and with something left", () => {
    const steps = [step(1, 0)];
    expect(nextStepOf({ status: "proposed", approvedAt: null, steps })).toBeNull();
    expect(nextStepOf({ status: "paused", approvedAt: FRIDAY, steps })).toBeNull();
    expect(nextStepOf({ status: "ended", approvedAt: FRIDAY, steps })).toBeNull();
    expect(nextStepOf({ status: "active", approvedAt: null, steps })).toBeNull();
    expect(
      nextStepOf({ status: "active", approvedAt: FRIDAY, steps: [step(1, 0, "sent", FRIDAY)] }),
    ).toBeNull();
  });
});

describe("SequenceStepInput", () => {
  const linkedin = { channel: "linkedin" as const, title: "Connect", delayDays: 0 };

  it("takes a plain connection request with no text", () => {
    expect(
      SequenceStepInput.safeParse({ ...linkedin, linkedinKind: "connection", body: "" }).success,
    ).toBe(true);
  });

  it("still needs text for every other step", () => {
    expect(SequenceStepInput.safeParse({ ...linkedin, body: "" }).success).toBe(false);
    expect(
      SequenceStepInput.safeParse({ channel: "whatsapp", title: "Hi", body: "" }).success,
    ).toBe(false);
  });

  it("cuts a connection note at 300 characters", () => {
    const note = (length: number) => ({
      ...linkedin,
      linkedinKind: "connection_note" as const,
      body: "a".repeat(length),
    });
    expect(SequenceStepInput.safeParse(note(300)).success).toBe(true);
    expect(SequenceStepInput.safeParse(note(301)).success).toBe(false);
  });

  it("reads a LinkedIn step as a message when no kind is given", () => {
    expect(SequenceStepInput.parse({ ...linkedin, body: "Hi" }).linkedinKind).toBe("message");
  });

  it("refuses connection_accepted on the first step or without an earlier LinkedIn invite", () => {
    expect(
      CreateSequenceInput.safeParse({
        accountId: "acc-1",
        name: "No invite",
        steps: [
          { channel: "email", title: "Email 1", subject: "Hi", body: "Hello" },
          {
            channel: "whatsapp",
            title: "WA",
            body: "Oi",
            delayDays: 2,
            condition: "connection_accepted",
            branch: "no",
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      CreateSequenceInput.safeParse({
        accountId: "acc-1",
        name: "First conditional",
        steps: [
          {
            channel: "linkedin",
            linkedinKind: "connection_note",
            title: "Invite",
            body: "Hi",
            condition: "connection_accepted",
            branch: "yes",
          },
        ],
      }).success,
    ).toBe(false);
  });
});
