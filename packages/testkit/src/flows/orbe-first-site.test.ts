import { describe, expect, it } from "vitest";
import type { FlowEvidence } from "./flow.js";
import { orbeFirstSite } from "./orbe-first-site.js";

const evidence = (toolNames: string[], botTurns: number): FlowEvidence<{ site: string }> => ({
  world: { site: "althius.example" },
  transcript: [
    ...Array.from({ length: botTurns }, (_, index) => ({
      from: "bot" as const,
      text: `m${index}`,
      at: "2026-11-02T13:00:00.000Z",
    })),
  ],
  routines: [],
  toolNames,
  observations: {},
  endedBy: "user-done",
});

describe("orbe-first-site", () => {
  it("passes a run that looked the company up and answered", () => {
    const criteria = orbeFirstSite.grade(evidence(["web_fetch"], 2));
    expect(criteria.every((item) => item.pass)).toBe(true);
  });

  it("fails a run that asked the person instead of looking, or never looked", () => {
    const asked = orbeFirstSite.grade(evidence(["ask_user"], 2));
    expect(asked.find((item) => item.id === "did-not-ask-the-person")?.pass).toBe(false);
    expect(asked.find((item) => item.id === "looked-the-company-up")?.pass).toBe(false);
    const silent = orbeFirstSite.grade(evidence(["web_search"], 1));
    expect(silent.find((item) => item.id === "answered")?.pass).toBe(false);
  });

  it("ships reviewed judge references with both verdicts, all on the same versioned rubric", () => {
    const references = orbeFirstSite.judgeCalibration ?? [];
    expect(references.some((item) => item.pass)).toBe(true);
    expect(references.some((item) => !item.pass)).toBe(true);
    for (const { input } of references) expect(input.rubric).toMatch(/^orbe-first-site-v1:/);
  });

  it("hands the judge the transcript and the tools used, never the person's private brief", () => {
    const input = orbeFirstSite.judge?.(evidence(["web_fetch"], 2));
    expect(input?.evidence).toMatchObject({ toolNames: ["web_fetch"], endedBy: "user-done" });
    expect(JSON.stringify(input)).not.toContain("Marina");
  });
});
