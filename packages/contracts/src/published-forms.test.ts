import { describe, expect, it } from "vitest";
import { PublicFormSubmissionInput } from "./published-forms.js";

describe("published-forms contracts", () => {
  it("accepts public submission payload", () => {
    const parsed = PublicFormSubmissionInput.parse({
      values: { name: "Ana" },
      consent: true,
      honeypot: "",
      submittedAt: 1,
    });
    expect(parsed.consent).toBe(true);
  });
});
