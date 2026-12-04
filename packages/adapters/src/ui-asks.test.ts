import { describe, expect, it } from "vitest";
import { isUiAskTool, redactUiAsk, UI_ASK_TOOL_DEFINITIONS, uiAskFor } from "./ui-asks.js";

describe("plan, confirm and form cards", () => {
  it("defines one tool per card", () => {
    expect(UI_ASK_TOOL_DEFINITIONS.map((tool) => tool.name)).toEqual([
      "propose_plan",
      "ask_confirm",
      "ask_form",
    ]);
    expect(isUiAskTool("ask_form")).toBe(true);
    expect(isUiAskTool("ask_user")).toBe(false);
  });

  it("shows a plan with Approve and Stop", () => {
    expect(
      uiAskFor("propose_plan", {
        title: "  Prospect   fintechs in Recife ",
        steps: ["Find 30 fintechs", " Enrich the decision makers ", ""],
      }),
    ).toEqual({
      text: "Prospect fintechs in Recife",
      plan: { items: ["Find 30 fintechs", "Enrich the decision makers"] },
      actions: [
        { id: "plan-approve", label: "Approve" },
        { id: "plan-stop", label: "Stop" },
      ],
    });
    expect(() => uiAskFor("propose_plan", { title: "x", steps: ["only one"] })).toThrow(
      "two to twelve",
    );
  });

  it("asks to confirm with facts and a preview", () => {
    expect(
      uiAskFor("ask_confirm", {
        title: "Send this e-mail to Ana?",
        fields: [{ label: "To", value: "ana@acme.com" }],
        preview: "Oi Ana, ...",
        danger: false,
      }),
    ).toEqual({
      text: "Send this e-mail to Ana?",
      confirm: { fields: [{ label: "To", value: "ana@acme.com" }], preview: "Oi Ana, ..." },
      actions: [
        { id: "confirm", label: "Confirm" },
        { id: "cancel", label: "Cancel" },
      ],
    });
    expect(uiAskFor("ask_confirm", { title: "Delete 40 leads?", danger: true }).confirm).toEqual({
      danger: true,
    });
  });

  it("builds a form and rejects fields it cannot show", () => {
    const ask = uiAskFor("ask_form", {
      title: "New contact",
      fields: [
        { id: "name", kind: "text", label: "Name", required: true },
        { id: "stage", kind: "select", label: "Stage", options: ["Lead", "Client"] },
      ],
    });
    expect(ask.actions).toBeUndefined();
    expect(ask.form?.fields).toHaveLength(2);
    expect(() =>
      uiAskFor("ask_form", { title: "x", fields: [{ id: "a", kind: "select", label: "A" }] }),
    ).toThrow("needs options");
    expect(() =>
      uiAskFor("ask_form", {
        title: "x",
        fields: [
          { id: "a", kind: "text", label: "A" },
          { id: "a", kind: "text", label: "B" },
        ],
      }),
    ).toThrow("unique");
    expect(() => uiAskFor("ask_form", { title: "x", fields: [] })).toThrow("one to twelve");
  });

  it("redacts every text a card shows", () => {
    const redact = (text: string) => text.replaceAll("sk-123", "[redacted]");
    const form = redactUiAsk(
      uiAskFor("ask_form", {
        title: "t",
        fields: [{ id: "k", kind: "text", label: "Key sk-123", value: "sk-123" }],
      }),
      redact,
    );
    expect(form.form?.fields[0]).toMatchObject({ label: "Key [redacted]", value: "[redacted]" });
    const confirm = redactUiAsk(
      uiAskFor("ask_confirm", { title: "t", preview: "token sk-123" }),
      redact,
    );
    expect(confirm.confirm?.preview).toBe("token [redacted]");
  });
});
