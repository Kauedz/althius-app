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

import { chooseOption, closeMenu, optionValues } from "../../lib/select-test-utils";
import type { StepDraft } from "./sequence-draft";
import { StepEditor } from "./step-editor";

const step = (overrides: Partial<StepDraft> = {}): StepDraft => ({
  channel: "email",
  linkedinKind: "message",
  contactId: "c-1",
  delayDays: 2,
  title: "Intro",
  subject: "Hello",
  body: "Hi there",
  ...overrides,
});

const contacts = [
  { id: "c-1", name: "Marina Costa" },
  { id: "c-2", name: "Rui Alves" },
];

const data = {
  account: { name: "Acme Cargas", segment: "Logística", domain: "acme.example" },
  contact: { name: "Marina Costa", role: "Head", email: "marina@acme.example" },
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

function show(
  value: StepDraft = step(),
  props: {
    index?: number;
    total?: number;
    editable?: boolean;
    hasInviteBefore?: boolean;
    selectedContactPhone?: string | null;
    onValidateWhatsapp?: (phone: string) => Promise<{
      status: "valid" | "invalid" | "unavailable" | "no_account";
      identifier: string | null;
    }>;
  } = {},
) {
  const handlers = { onChange: vi.fn(), onMove: vi.fn(), onDelete: vi.fn() };
  act(() =>
    root.render(
      <StepEditor
        step={value}
        index={props.index ?? 1}
        total={props.total ?? 3}
        hasInviteBefore={props.hasInviteBefore}
        selectedContactPhone={props.selectedContactPhone}
        onValidateWhatsapp={props.onValidateWhatsapp}
        editable={props.editable ?? true}
        contacts={contacts}
        data={data}
        {...handlers}
      />,
    ),
  );
  return handlers;
}

const field = <T extends HTMLElement>(label: string) =>
  container.querySelector<T>(`[aria-label="${label}"]`);
const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === label);

async function type(label: string, value: string) {
  const input = field<HTMLInputElement | HTMLTextAreaElement>(label);
  if (!input) throw new Error(`${label} missing`);
  const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(prototype.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("StepEditor", () => {
  it("says which step it is", () => {
    show(step(), { index: 1, total: 3 });
    expect(container.textContent).toContain("Step 2 of 3");
  });

  it("offers the three channels and changes the step's channel", async () => {
    const { onChange } = show();
    const tabs = [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
    expect(tabs).toEqual(["Email", "LinkedIn", "WhatsApp"]);
    expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe(
      "Email",
    );
    await act(async () => button("WhatsApp")?.click());
    expect(onChange).toHaveBeenCalledWith({ channel: "whatsapp" });
  });

  it("asks for a subject only on e-mail", async () => {
    const { onChange } = show();
    await type("Subject", "New subject");
    expect(onChange).toHaveBeenCalledWith({ subject: "New subject" });
    act(() => root.unmount());
    root = createRoot(container);
    show(step({ channel: "whatsapp" }));
    expect(field("Subject")).toBeNull();
  });

  describe("on LinkedIn", () => {
    const linkedin = (overrides: Partial<StepDraft> = {}) =>
      step({ channel: "linkedin", ...overrides });

    it("asks what the step does only there", async () => {
      show();
      expect(field("LinkedIn type")).toBeNull();
      act(() => root.unmount());
      root = createRoot(container);
      show(linkedin());
      await optionValues("LinkedIn type");
      expect(
        [...document.querySelectorAll('[role="option"]')].map((option) => option.textContent),
      ).toEqual(["Message", "Connection request", "Connection request with a note"]);
    });

    it("changes what the step does", async () => {
      const { onChange } = show(linkedin());
      await chooseOption("LinkedIn type", "connection");
      expect(onChange).toHaveBeenCalledWith({ linkedinKind: "connection" });
    });

    it("has no message to write for a plain connection request", () => {
      show(linkedin({ linkedinKind: "connection", body: "" }));
      expect(field("Message")).toBeNull();
    });

    it("counts the characters of a connection note against the 300 LinkedIn allows", () => {
      show(linkedin({ linkedinKind: "connection_note", body: "Hello" }));
      expect(container.textContent).toContain("5/300");
    });
  });

  it("chooses the contact the step goes to", async () => {
    const { onChange } = show();
    await optionValues("Contact");
    expect(
      [...document.querySelectorAll('[role="option"]')].map((option) => option.textContent),
    ).toEqual(["—", "Marina Costa", "Rui Alves"]);
    await closeMenu();
    await chooseOption("Contact", "c-2");
    expect(onChange).toHaveBeenCalledWith({ contactId: "c-2" });
  });

  it("changes the title, the message and the wait", async () => {
    const { onChange } = show();
    await type("Title", "Follow up");
    expect(onChange).toHaveBeenCalledWith({ title: "Follow up" });
    await type("Message", "Hello again");
    expect(onChange).toHaveBeenCalledWith({ body: "Hello again" });
    await type("Business days", "4");
    expect(onChange).toHaveBeenCalledWith({ delayDays: 4 });
  });

  it("does not ask the first step to wait", () => {
    show(step(), { index: 0 });
    expect(field("Business days")).toBeNull();
  });

  it("puts a variable where the cursor is in the message", async () => {
    const { onChange } = show(step({ body: "Hello " }));
    const message = field<HTMLTextAreaElement>("Message");
    await act(async () => {
      message?.focus();
      message?.setSelectionRange(6, 6);
    });
    await act(async () => button("{{primeiro_nome}}")?.click());
    expect(onChange).toHaveBeenCalledWith({ body: "Hello {{primeiro_nome}}" });
  });

  it("puts a variable in the subject when that is the field last used", async () => {
    const { onChange } = show(step({ subject: "Hi " }));
    const subject = field<HTMLInputElement>("Subject");
    await act(async () => {
      subject?.focus();
      subject?.setSelectionRange(3, 3);
    });
    await act(async () => button("{{empresa}}")?.click());
    expect(onChange).toHaveBeenCalledWith({ subject: "Hi {{empresa}}" });
  });

  it("moves and deletes the step, and holds still where it cannot", async () => {
    const { onMove, onDelete } = show(step(), { index: 1, total: 3 });
    await act(async () => field<HTMLButtonElement>("Move up")?.click());
    await act(async () => field<HTMLButtonElement>("Move down")?.click());
    await act(async () => field<HTMLButtonElement>("Delete step")?.click());
    expect(onMove.mock.calls).toEqual([[-1], [1]]);
    expect(onDelete).toHaveBeenCalledOnce();
    act(() => root.unmount());
    root = createRoot(container);
    show(step(), { index: 0, total: 1 });
    expect(field<HTMLButtonElement>("Move up")?.disabled).toBe(true);
    expect(field<HTMLButtonElement>("Move down")?.disabled).toBe(true);
    expect(field<HTMLButtonElement>("Delete step")?.disabled).toBe(true);
  });

  it("shows how the step arrives, with the variables filled", () => {
    show(step({ body: "Oi {{primeiro_nome}}" }));
    const preview = container.querySelector('[aria-label="How it arrives"]');
    expect(preview?.textContent).toContain("Oi Marina");
  });

  it("offers connection_accepted only when an earlier LinkedIn invite exists and edits branches", async () => {
    const withoutInvite = show(step(), { index: 1, hasInviteBefore: false });
    expect(await optionValues("Condition")).toEqual(["", "replied", "opened"]);
    await closeMenu();
    await chooseOption("Condition", "replied");
    expect(withoutInvite.onChange).toHaveBeenCalledWith({ condition: "replied", branch: "yes" });

    act(() => root.unmount());
    root = createRoot(container);
    const withInvite = show(step({ condition: "connection_accepted", branch: "yes" }), {
      index: 1,
      hasInviteBefore: true,
    });
    expect(await optionValues("Condition")).toEqual([
      "",
      "connection_accepted",
      "replied",
      "opened",
    ]);
    await closeMenu();
    await chooseOption("Tree branch", "no");
    expect(withInvite.onChange).toHaveBeenCalledWith({ branch: "no" });
    await chooseOption("Condition", "");
    expect(withInvite.onChange).toHaveBeenCalledWith({ condition: undefined, branch: undefined });
  });

  it("is read-only when the step cannot be edited, and still shows how it arrives", () => {
    show(step({ body: "Oi {{primeiro_nome}}" }), { editable: false });
    expect(container.querySelector("input, textarea, select")).toBeNull();
    expect(container.querySelector('[role="tab"]')).toBeNull();
    expect(field("Move up")).toBeNull();
    expect(container.textContent).toContain("Intro");
    expect(container.querySelector('[aria-label="How it arrives"]')?.textContent).toContain(
      "Oi Marina",
    );
  });

  it("validates WhatsApp numbers inline and displays the status", async () => {
    const validate = vi
      .fn()
      .mockResolvedValueOnce({ status: "valid", identifier: "+5511999998888" })
      .mockResolvedValueOnce({ status: "unavailable", identifier: "+5511999998888" });
    show(step({ channel: "whatsapp" }), {
      selectedContactPhone: "(11) 99999-8888",
      onValidateWhatsapp: validate,
    });
    const validateBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Validate WhatsApp"),
    );
    expect(validateBtn).toBeDefined();
    await act(async () => validateBtn?.click());
    expect(validate).toHaveBeenCalledWith("(11) 99999-8888");
    expect(container.textContent).toContain("Valid WhatsApp number (+5511999998888)");

    await act(async () => validateBtn?.click());
    expect(container.textContent).toContain("This WhatsApp number is not registered on WhatsApp");
  });
});
