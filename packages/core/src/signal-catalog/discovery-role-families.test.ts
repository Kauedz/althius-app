import { describe, expect, it } from "vitest";
import { jobTitleMatchesRoles } from "./discovery-role-families.js";
import { LABELED_JOB_TITLES } from "./discovery-role-titles.fixture.js";

function measure() {
  let truePositives = 0;
  let falsePositives = 0;
  let falseNegatives = 0;
  const mistakes: string[] = [];
  for (const { roles, title, relevant } of LABELED_JOB_TITLES) {
    const accepted = jobTitleMatchesRoles(title, roles);
    if (accepted && relevant) truePositives += 1;
    else if (accepted) {
      falsePositives += 1;
      mistakes.push(`accepted "${title}" for ${roles.join(", ")}`);
    } else if (relevant) {
      falseNegatives += 1;
      mistakes.push(`rejected "${title}" for ${roles.join(", ")}`);
    }
  }
  return {
    precision: truePositives / (truePositives + falsePositives),
    recall: truePositives / (truePositives + falseNegatives),
    mistakes,
  };
}

describe("job title classifier on labeled titles", () => {
  it("labels at least 200 titles", () => {
    expect(LABELED_JOB_TITLES.length).toBeGreaterThanOrEqual(200);
  });

  it("keeps precision at 90% or more and recall at 80% or more", () => {
    const { precision, recall, mistakes } = measure();
    expect({ precision, recall, mistakes }).toMatchObject({
      precision: expect.toSatisfy((value: number) => value >= 0.9),
      recall: expect.toSatisfy((value: number) => value >= 0.8),
    });
  });

  it("rejects an IT manager for a sales role and accepts pre-sales for SDR", () => {
    expect(jobTitleMatchesRoles("Gerente de TI", ["Gerente comercial"])).toBe(false);
    expect(jobTitleMatchesRoles("Pré-vendas", ["SDR"])).toBe(true);
  });
});
