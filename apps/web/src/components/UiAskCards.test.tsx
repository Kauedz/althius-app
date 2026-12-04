// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: ReactNode }) => children,
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) => String.raw(parts, ...values),
  }),
}));
vi.mock("@althius/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../lib/rpc", () => ({ rpc: {} }));

import type { AskBlock } from "./AskCard";
import { AskCard } from "./AskCard";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function render(block: AskBlock, onAnswer = vi.fn(async (_text: string) => undefined)) {
  await act(async () =>
    root.render(
      <AskCard
        block={block}
        canAnswer
        canDismiss={false}
        onAnswer={onAnswer}
        onDismiss={async () => undefined}
      />,
    ),
  );
  return onAnswer;
}

function button(label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

async function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const plan: AskBlock = {
  kind: "ask",
  text: "Prospect fintechs in Recife",
  plan: { items: ["Find 30 fintechs", "Enrich the decision makers"] },
  actions: [
    { id: "plan-approve", label: "Approve" },
    { id: "plan-stop", label: "Stop" },
  ],
  status: "pending",
};

it("shows the plan's steps and answers Approve with its action id", async () => {
  const onAnswer = await render(plan);
  expect(container.querySelector("[data-testid=plan-approval-card]")).not.toBeNull();
  expect([...container.querySelectorAll("li")].map((item) => item.textContent)).toEqual([
    "1Find 30 fintechs",
    "2Enrich the decision makers",
  ]);
  await act(async () => button("Approve plan").click());
  expect(onAnswer).toHaveBeenCalledWith("plan-approve");
  expect(container.querySelector("[data-testid=ui-ask-outcome]")?.textContent).toBe(
    "Plan approved",
  );
});

it("shows a stopped plan as stopped", async () => {
  await render({ ...plan, status: "answered", answer: "plan-stop" });
  expect(container.querySelector("[data-testid=ui-ask-outcome]")?.textContent).toBe("Stopped");
  expect(container.querySelectorAll("button")).toHaveLength(0);
});

it("confirms with facts and a preview", async () => {
  const onAnswer = await render({
    kind: "ask",
    text: "Send this e-mail to Ana?",
    confirm: { fields: [{ label: "To", value: "ana@acme.com" }], preview: "Oi Ana" },
    actions: [
      { id: "confirm", label: "Confirm" },
      { id: "cancel", label: "Cancel" },
    ],
    status: "pending",
  });
  expect(container.textContent).toContain("ana@acme.com");
  expect(container.textContent).toContain("Oi Ana");
  await act(async () => button("Cancel").click());
  expect(onAnswer).toHaveBeenCalledWith("cancel");
});

it("keeps a form open until required fields are filled, then sends Label: value lines", async () => {
  const onAnswer = await render({
    kind: "ask",
    text: "New contact",
    form: {
      fields: [
        { id: "name", kind: "text", label: "Name", required: true },
        { id: "company", kind: "text", label: "Company", value: "Acme" },
      ],
    },
    status: "pending",
  });
  await act(async () => button("Send").click());
  expect(onAnswer).not.toHaveBeenCalled();
  expect(container.querySelector("[role=alert]")?.textContent).toBe("Fill in this field");
  const [name] = container.querySelectorAll("input");
  await type(name as HTMLInputElement, "Ana");
  await act(async () => button("Send").click());
  expect(onAnswer).toHaveBeenCalledWith("Name: Ana\nCompany: Acme");
});
