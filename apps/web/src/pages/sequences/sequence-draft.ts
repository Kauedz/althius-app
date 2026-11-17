import type {
  LinkedinKind,
  Sequence,
  SequenceBranch,
  SequenceChannel,
  SequenceCondition,
  SequenceStepInput,
} from "@althius/contracts";
import { LINKEDIN_NOTE_MAX_LENGTH } from "@althius/contracts";

/** A step as the editor holds it: every field is text or a number, so it can be typed into before it is complete. */
export interface StepDraft {
  channel: SequenceChannel;
  /** Only read for LinkedIn. */
  linkedinKind: LinkedinKind;
  contactId: string | null;
  /** Business days after the step before it. */
  delayDays: number;
  title: string;
  subject: string;
  body: string;
  condition?: SequenceCondition | undefined;
  branch?: SequenceBranch | undefined;
}

/** A step to write: an e-mail that waits two business days after the one before it. */
export const blankStep = (channel: SequenceChannel = "email", delayDays = 2): StepDraft => ({
  channel,
  linkedinKind: "message",
  contactId: null,
  delayDays,
  title: "",
  subject: "",
  body: "",
});

export function draftsOf(sequence: Pick<Sequence, "steps">): StepDraft[] {
  return [...sequence.steps]
    .sort((a, b) => a.order - b.order)
    .map((step) => ({
      channel: step.channel,
      linkedinKind: step.linkedinKind,
      contactId: step.contactId,
      delayDays: step.delayDays,
      title: step.title,
      subject: step.subject ?? "",
      body: step.body,
      ...(step.condition ? { condition: step.condition } : {}),
      ...(step.branch ? { branch: step.branch } : {}),
    }));
}

/** What the API takes to replace a sequence's steps: a subject only for e-mail, a contact only when chosen. */
export function toStepInputs(drafts: StepDraft[]): SequenceStepInput[] {
  return drafts.map((step) => ({
    channel: step.channel,
    title: step.title,
    ...(step.channel === "email" && step.subject ? { subject: step.subject } : {}),
    ...(step.channel === "linkedin" ? { linkedinKind: step.linkedinKind } : {}),
    body: isPlainConnection(step) ? "" : step.body,
    delayDays: step.delayDays,
    ...(step.contactId ? { contactId: step.contactId } : {}),
    ...(step.condition ? { condition: step.condition } : {}),
    ...(step.branch ? { branch: step.branch } : {}),
  }));
}

/** A connection request with no note has no text to write. */
export const isPlainConnection = (step: Pick<StepDraft, "channel" | "linkedinKind">) =>
  step.channel === "linkedin" && step.linkedinKind === "connection";

/** A title and a message are needed (not for a plain connection request), and a subject for e-mail. */
export function isComplete(step: StepDraft): boolean {
  const noteTooLong =
    step.channel === "linkedin" &&
    step.linkedinKind === "connection_note" &&
    step.body.trim().length > LINKEDIN_NOTE_MAX_LENGTH;
  return Boolean(
    step.title.trim() &&
      !noteTooLong &&
      (step.body.trim() || isPlainConnection(step)) &&
      (step.channel !== "email" || step.subject.trim()),
  );
}

/** What comes first waits for nothing: after approval it goes out at once. */
function firstWaitsForNothing(drafts: StepDraft[]): StepDraft[] {
  const [first, ...rest] = drafts;
  return first && first.delayDays !== 0 ? [{ ...first, delayDays: 0 }, ...rest] : drafts;
}

/** Swaps a step with its neighbour, each keeping its own wait. Stays put at the ends. */
export function moveStep(drafts: StepDraft[], index: number, by: -1 | 1): StepDraft[] {
  const to = index + by;
  const from = drafts[index];
  const other = drafts[to];
  if (!from || !other) return drafts;
  const next = [...drafts];
  next[index] = other;
  next[to] = from;
  return firstWaitsForNothing(next);
}

/** Removes a step; a sequence always keeps at least one. */
export function removeStep(drafts: StepDraft[], index: number): StepDraft[] {
  if (drafts.length <= 1) return drafts;
  return firstWaitsForNothing(drafts.filter((_, at) => at !== index));
}

/** The business days from the first step to the last. */
export function totalWait(drafts: StepDraft[]): number {
  return drafts.slice(1).reduce((sum, step) => sum + step.delayDays, 0);
}

export function sameDrafts(a: StepDraft[], b: StepDraft[]): boolean {
  return (
    a.length === b.length &&
    a.every((step, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        step.channel === other.channel &&
        step.linkedinKind === other.linkedinKind &&
        step.contactId === other.contactId &&
        step.delayDays === other.delayDays &&
        step.title === other.title &&
        step.subject === other.subject &&
        step.body === other.body &&
        step.condition === other.condition &&
        step.branch === other.branch
      );
    })
  );
}
