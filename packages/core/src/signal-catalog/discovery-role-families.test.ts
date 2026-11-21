import { describe, expect, it } from "vitest";
import {
  committeeRoleTitles,
  jobTitleFitsPlan,
  jobTitleMatchesRoles,
  validJobRolePlan,
} from "./discovery-role-families.js";
import { LABELED_JOB_TITLES, type LabeledJobTitle } from "./discovery-role-titles.fixture.js";
import { HELD_OUT_JOB_TITLES } from "./discovery-role-titles.holdout.fixture.js";

function measure(labeled: readonly LabeledJobTitle[] = LABELED_JOB_TITLES) {
  let truePositives = 0;
  let falsePositives = 0;
  let falseNegatives = 0;
  const mistakes: string[] = [];
  for (const { roles, title, relevant } of labeled) {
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

  it("keeps a held-out set of at least 60 titles apart from the tuning set", () => {
    const key = (item: { roles: readonly string[]; title: string }) =>
      `${item.roles.join("|")}::${item.title.toLowerCase()}`;
    const tuning = new Set(LABELED_JOB_TITLES.map(key));
    expect(HELD_OUT_JOB_TITLES.length).toBeGreaterThanOrEqual(60);
    expect(HELD_OUT_JOB_TITLES.filter((item) => tuning.has(key(item)))).toEqual([]);
  });

  it("keeps precision at 90% or more and recall at 80% or more on titles it was never tuned on", () => {
    const { precision, recall, mistakes } = measure(HELD_OUT_JOB_TITLES);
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

describe("a model's role plan", () => {
  it("drops terms outside the family and falls back on anything it cannot read", () => {
    expect(
      validJobRolePlan({ family: "sales", terms: ["Closer", "closer", "Tech Lead"] }, ["Closer"]),
    ).toEqual({ family: "sales", terms: ["Closer"], negatives: [] });
    expect(validJobRolePlan("not json", ["SDR"])).toBeUndefined();
    expect(validJobRolePlan(["SDR"], ["SDR"])).toBeUndefined();
    expect(validJobRolePlan({ family: "sales", terms: "SDR" }, ["SDR"])).toBeUndefined();
    expect(validJobRolePlan({ family: "sales", terms: ["SDR"], seniority: "rei" }, [])).toEqual({
      family: "sales",
      terms: ["SDR"],
      negatives: [],
    });
  });

  it("leaves out the plan's negatives and titles of another level", () => {
    const plan = validJobRolePlan(
      { family: "sales", terms: ["vendas"], negatives: ["varejo"], seniority: "gerente" },
      ["Gerente comercial"],
    )!;
    expect(jobTitleFitsPlan("Gerente de Vendas", plan)).toBe(true);
    expect(jobTitleFitsPlan("Head Comercial", plan)).toBe(true);
    expect(jobTitleFitsPlan("Vendas", plan)).toBe(true);
    expect(jobTitleFitsPlan("Gerente de Vendas Varejo", plan)).toBe(false);
    expect(jobTitleFitsPlan("Vendedor Júnior", plan)).toBe(false);
    expect(jobTitleFitsPlan("SDR", plan)).toBe(false);
  });
});

describe("committee role titles", () => {
  it("turns an area into its family's titles, so comercial looks for SDRs, closers and sales managers", () => {
    const titles = committeeRoleTitles(["comercial"], 5);
    expect(titles).toEqual(expect.arrayContaining(["SDR", "closer", "gerente comercial"]));
    expect(committeeRoleTitles(["Time de Vendas"], 5)).toEqual(titles);
    expect(committeeRoleTitles(["área jurídica"], 5)).toContain("gerente jurídico");
    expect(committeeRoleTitles(["Jurídico"], 5)).toContain("diretor jurídico");
    expect(committeeRoleTitles(["TI"], 5)).toContain("CTO");
  });

  it("keeps specific roles as asked, in their place, and lets the areas share the rest", () => {
    expect(committeeRoleTitles(["Diretor Comercial"], 5)).toEqual(["Diretor Comercial"]);
    expect(committeeRoleTitles(["Compras", "comercial"], 5)).toEqual([
      "Compras",
      "gerente comercial",
      "SDR",
      "closer",
      "diretor comercial",
    ]);
    expect(committeeRoleTitles(["comercial", "jurídico", "Compras"], 5)).toEqual([
      "gerente comercial",
      "SDR",
      "diretor jurídico",
      "gerente jurídico",
      "Compras",
    ]);
    expect(committeeRoleTitles([], 5)).toEqual([]);
  });
});
