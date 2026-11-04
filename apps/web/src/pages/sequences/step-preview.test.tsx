// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import type { VariableData } from "@althius/contracts";
import type { StepDraft } from "./sequence-draft";
import { StepPreview } from "./step-preview";

const step = (overrides: Partial<StepDraft> = {}): StepDraft => ({
  channel: "email",
  linkedinKind: "message",
  contactId: "c-1",
  delayDays: 0,
  title: "Intro",
  subject: "{{empresa}} e nós",
  body: "Oi {{primeiro_nome}}, aqui é {{remetente.nome}}.",
  ...overrides,
});

const data = {
  account: { name: "Acme Cargas", segment: null, domain: "acme.example" },
  contact: { name: "Marina Costa", role: null, email: "marina@acme.example" },
  sender: { name: "Ana Lima" },
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const show = (value: StepDraft, withData: VariableData = data) =>
  act(async () => root.render(<StepPreview step={value} data={withData} />));
const marks = (kind: string) =>
  [...container.querySelectorAll(`mark[data-kind="${kind}"]`)].map((mark) => mark.textContent);

describe("StepPreview", () => {
  it("is a region named for what it shows", async () => {
    await show(step());
    expect(container.querySelector('[aria-label="How it arrives"]')).not.toBeNull();
  });

  it("shows an e-mail with its subject, the sender and the contact it goes to", async () => {
    await show(step());
    const text = container.textContent ?? "";
    expect(text).toContain("Acme Cargas e nós");
    expect(text).toContain("Oi Marina, aqui é Ana Lima.");
    expect(text).toContain("Ana Lima");
    expect(text).toContain("Marina Costa");
    expect(text).toContain("marina@acme.example");
  });

  it("marks what a variable filled in and what it could not fill", async () => {
    await show(step({ body: "{{primeiro_nome}} · {{cargo}} · {{conta.segmento}}" }));
    expect(marks("value")).toContain("Marina");
    expect(marks("missing")).toEqual(["{{cargo}}", "{{conta.segmento}}"]);
  });

  it("shows a WhatsApp chat with the contact", async () => {
    await show(step({ channel: "whatsapp", subject: "" }));
    expect(container.querySelector('[data-channel="whatsapp"]')).not.toBeNull();
    expect(container.textContent).toContain("Marina Costa");
    expect(container.textContent).toContain("Oi Marina, aqui é Ana Lima.");
    expect(container.textContent).not.toContain("Acme Cargas e nós");
  });

  it("shows a LinkedIn message from the sender", async () => {
    await show(step({ channel: "linkedin", subject: "" }));
    expect(container.querySelector('[data-channel="linkedin"]')).not.toBeNull();
    expect(container.textContent).toContain("Ana Lima");
    expect(container.textContent).toContain("Oi Marina, aqui é Ana Lima.");
  });

  it("keeps a place for a message that is not written yet", async () => {
    await show(step({ subject: "", body: "" }));
    expect(container.querySelector('[data-empty="true"]')).not.toBeNull();
  });

  it("copes with no contact, no account data and no sender", async () => {
    await show(step({ contactId: null }), {});
    expect(marks("missing")).toEqual(["{{empresa}}", "{{primeiro_nome}}", "{{remetente.nome}}"]);
  });
});
