import type { Sequence } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import type { StepDraft } from "./sequence-draft";
import {
  blankStep,
  draftsOf,
  isComplete,
  moveStep,
  removeStep,
  sameDrafts,
  toStepInputs,
  totalWait,
} from "./sequence-draft";

const draft = (overrides: Partial<StepDraft> = {}): StepDraft => ({
  channel: "email",
  linkedinKind: "message",
  contactId: null,
  delayDays: 0,
  title: "Intro",
  subject: "Hello",
  body: "Hi there",
  ...overrides,
});

describe("draftsOf", () => {
  it("takes the steps of a sequence in order, with an empty subject for the ones without", () => {
    const steps: Sequence["steps"] = [
      {
        id: "s1",
        order: 1,
        channel: "email",
        linkedinKind: "message",
        contactId: "c-1",
        delayDays: 0,
        title: "Intro",
        subject: "Hello",
        body: "Hi",
        status: "pending",
        sentAt: null,
      },
      {
        id: "s2",
        order: 2,
        channel: "linkedin",
        linkedinKind: "message",
        contactId: null,
        delayDays: 3,
        title: "Nudge",
        subject: null,
        body: "Saw your post",
        status: "pending",
        sentAt: null,
      },
    ];
    expect(draftsOf({ steps })).toEqual([
      draft({ contactId: "c-1", body: "Hi" }),
      draft({
        channel: "linkedin",
        delayDays: 3,
        title: "Nudge",
        subject: "",
        body: "Saw your post",
      }),
    ]);
  });
});

describe("toStepInputs", () => {
  it("keeps the subject only for e-mail and the contact only when there is one", () => {
    expect(
      toStepInputs([
        draft({ contactId: "c-1" }),
        draft({ channel: "whatsapp", subject: "stale", delayDays: 2 }),
      ]),
    ).toEqual([
      {
        channel: "email",
        title: "Intro",
        subject: "Hello",
        body: "Hi there",
        delayDays: 0,
        contactId: "c-1",
      },
      { channel: "whatsapp", title: "Intro", body: "Hi there", delayDays: 2 },
    ]);
  });
});

describe("a LinkedIn step", () => {
  it("sends its kind, and no text for a plain connection request", () => {
    expect(
      toStepInputs([
        draft({ channel: "linkedin", linkedinKind: "connection", body: "left over" }),
        draft({ channel: "linkedin", linkedinKind: "connection_note", body: "Hi" }),
      ]),
    ).toMatchObject([
      { channel: "linkedin", linkedinKind: "connection", body: "" },
      { channel: "linkedin", linkedinKind: "connection_note", body: "Hi" },
    ]);
  });

  it("needs no message for a plain connection request, but does for a note", () => {
    const linkedin = { channel: "linkedin" as const, body: "" };
    expect(isComplete(draft({ ...linkedin, linkedinKind: "connection" }))).toBe(true);
    expect(isComplete(draft({ ...linkedin, linkedinKind: "connection_note" }))).toBe(false);
    expect(isComplete(draft({ ...linkedin, linkedinKind: "message" }))).toBe(false);
  });
});

describe("isComplete", () => {
  it("needs a title and a message, and a subject for e-mail only", () => {
    expect(isComplete(draft())).toBe(true);
    expect(isComplete(draft({ title: "  " }))).toBe(false);
    expect(isComplete(draft({ body: "" }))).toBe(false);
    expect(isComplete(draft({ subject: "" }))).toBe(false);
    expect(isComplete(draft({ channel: "whatsapp", subject: "" }))).toBe(true);
  });
});

describe("blankStep", () => {
  it("is an empty e-mail that waits two business days", () => {
    expect(blankStep()).toEqual({
      channel: "email",
      linkedinKind: "message",
      contactId: null,
      delayDays: 2,
      title: "",
      subject: "",
      body: "",
    });
  });
});

describe("moveStep", () => {
  const steps = [
    draft({ title: "A", delayDays: 0 }),
    draft({ title: "B", delayDays: 3 }),
    draft({ title: "C", delayDays: 5 }),
  ];

  it("swaps a step with its neighbour, and what comes first waits for nothing", () => {
    const moved = moveStep(steps, 1, -1);
    expect(moved.map((step) => step.title)).toEqual(["B", "A", "C"]);
    expect(moved[0]?.delayDays).toBe(0);
  });

  it("moves later steps down with their own wait", () => {
    const moved = moveStep(steps, 1, 1);
    expect(moved.map((step) => [step.title, step.delayDays])).toEqual([
      ["A", 0],
      ["C", 5],
      ["B", 3],
    ]);
  });

  it("stays put at the ends", () => {
    expect(moveStep(steps, 0, -1)).toEqual(steps);
    expect(moveStep(steps, 2, 1)).toEqual(steps);
  });
});

describe("removeStep", () => {
  it("removes a step but never the last one", () => {
    const steps = [draft({ title: "A" }), draft({ title: "B" })];
    expect(removeStep(steps, 0).map((step) => step.title)).toEqual(["B"]);
    expect(removeStep([draft()], 0)).toHaveLength(1);
  });
});

describe("totalWait", () => {
  it("adds the waits of the steps after the first", () => {
    expect(
      totalWait([draft({ delayDays: 9 }), draft({ delayDays: 2 }), draft({ delayDays: 4 })]),
    ).toBe(6);
    expect(totalWait([draft()])).toBe(0);
  });
});

describe("sameDrafts", () => {
  it("compares by value", () => {
    expect(sameDrafts([draft()], [draft()])).toBe(true);
    expect(sameDrafts([draft()], [draft({ body: "other" })])).toBe(false);
    expect(sameDrafts([draft()], [draft(), draft()])).toBe(false);
  });
});
