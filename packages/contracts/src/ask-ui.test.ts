import { describe, expect, it } from "vitest";
import { AskForm, askFormFieldProblem, formAnswerText, missingFormFields } from "./ask-ui.js";

const form = AskForm.parse({
  fields: [
    { id: "name", kind: "text", label: "Nome", required: true },
    { id: "notes", kind: "textarea", label: "Notas" },
    { id: "stage", kind: "segmented", label: "Etapa", options: ["Lead", "Cliente"] },
  ],
});

describe("ask form helpers", () => {
  it("lists the required fields left empty", () => {
    expect(missingFormFields(form, { name: "  " })).toEqual(["name"]);
    expect(missingFormFields(form, { name: "Ana" })).toEqual([]);
  });

  it("answers with one line per filled field in form order", () => {
    expect(formAnswerText(form, { stage: "Lead", name: "Ana", notes: "linha 1\nlinha 2" })).toBe(
      "Nome: Ana\nNotas: linha 1 / linha 2\nEtapa: Lead",
    );
  });

  it("checks options against the field kind", () => {
    expect(askFormFieldProblem({ id: "a", kind: "select", label: "A" })).toContain("needs options");
    expect(askFormFieldProblem({ id: "a", kind: "date", label: "A", options: ["x"] })).toContain(
      "only select",
    );
    expect(
      askFormFieldProblem({
        id: "a",
        kind: "segmented",
        label: "A",
        options: ["1", "2", "3", "4", "5", "6", "7"],
      }),
    ).toContain("up to 6");
    expect(askFormFieldProblem({ id: "a", kind: "text", label: "A" })).toBeUndefined();
  });
});
