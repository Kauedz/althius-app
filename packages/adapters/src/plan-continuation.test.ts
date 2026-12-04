import { describe, expect, it } from "vitest";
import { AUTOMATED_MESSAGE_LABEL } from "./automated-messages.js";
import {
  NEXT_STEP_CONTINUATION_LIMIT,
  nextStepFollowUp,
  stoppedBeforeNextStep,
  waitsForUser,
} from "./plan-continuation.js";

describe("next-step continuation (OpenBot port)", () => {
  it("catches a reply that names the next step and stops", () => {
    for (const answer of [
      "Found 12 accounts in São Paulo. Let me now check which of them already have a cadence.",
      "I'll now update the three contacts.",
      "Encontrei 4 leads novos. Vou verificar os e-mails deles agora.",
      "Agora vou atualizar o CRM com esses dados.",
      "Done with the first half. Shall I continue?",
      "Checking the remaining accounts…",
    ])
      expect(stoppedBeforeNextStep(answer), answer).toBe(true);
  });

  it("leaves finished answers, questions and waits alone", () => {
    for (const answer of [
      "All 12 accounts are updated.",
      "Qual cidade você prefere: Recife ou Natal?",
      "I'll wait for your approval before sending.",
      "Vou enviar quando você confirmar.",
      "I'll check again tomorrow.",
      "",
    ])
      expect(stoppedBeforeNextStep(answer), answer).toBe(false);
  });

  it("knows when the bot is waiting for the person", () => {
    expect(waitsForUser("Which one should I use?")).toBe(true);
    expect(waitsForUser("I'll wait for your answer.")).toBe(true);
    expect(waitsForUser("Shall I continue?")).toBe(false);
    expect(waitsForUser("All done.")).toBe(false);
  });

  it("nudges at most the limit, labelled as automated, and says when it is the last", () => {
    const answer = "Let me now run the enrichment.";
    const first = nextStepFollowUp(answer, 0);
    expect(first?.startsWith(AUTOMATED_MESSAGE_LABEL)).toBe(true);
    expect(first).toContain(`Automatic continuation 1 of ${NEXT_STEP_CONTINUATION_LIMIT}.`);
    expect(first).toContain("This note does not approve a risky action.");
    const last = nextStepFollowUp(answer, NEXT_STEP_CONTINUATION_LIMIT - 1);
    expect(last).toContain("This can be the last automatic continuation");
    expect(nextStepFollowUp(answer, NEXT_STEP_CONTINUATION_LIMIT)).toBeUndefined();
    expect(nextStepFollowUp("All done.", 0)).toBeUndefined();
  });
});
