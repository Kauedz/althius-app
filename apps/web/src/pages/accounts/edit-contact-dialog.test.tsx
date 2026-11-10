// @vitest-environment jsdom

import type { Contact } from "@althius/contracts";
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

import { chooseOption } from "../../lib/select-test-utils";
import { EditContactDialog } from "./edit-contact-dialog";

const contact: Contact = {
  id: "c1",
  accountId: "a1",
  accountName: "Acme Cargas",
  name: "Ana Lima",
  role: "CFO",
  email: "ana@acme.example",
  phone: "+55 11 90000-0000",
  linkedinUrl: "https://linkedin.example/in/ana",
  committeeRole: null,
  committeeStatus: null,
  createdAt: "",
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

function show(onSave = vi.fn(async () => {}), onClose = vi.fn(), value: Contact | null = contact) {
  act(() => root.render(<EditContactDialog contact={value} onSave={onSave} onClose={onClose} />));
  return { onSave, onClose };
}

const field = (label: string) =>
  document.body.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
const button = (label: string) =>
  [...document.body.querySelectorAll("button")].find((b) => b.textContent === label);

async function type(label: string, value: string) {
  const input = field(label);
  if (!input) throw new Error(`${label} missing`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("EditContactDialog", () => {
  it("opens with what the contact has", () => {
    show();
    expect(["Name", "Role", "Email", "Phone", "LinkedIn"].map((l) => field(l)?.value)).toEqual([
      "Ana Lima",
      "CFO",
      "ana@acme.example",
      "+55 11 90000-0000",
      "https://linkedin.example/in/ana",
    ]);
  });

  it("is closed without a contact", () => {
    show(undefined, undefined, null);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it("saves every field, an emptied one meaning clear", async () => {
    const { onSave, onClose } = show();
    await type("Email", "ana.new@acme.example");
    await type("Phone", "");
    await act(async () => button("Save")?.click());
    expect(onSave).toHaveBeenCalledWith({
      id: "c1",
      name: "Ana Lima",
      role: "CFO",
      email: "ana.new@acme.example",
      phone: "",
      linkedinUrl: "https://linkedin.example/in/ana",
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("keeps Save off while nothing changed or the name is blank", async () => {
    show();
    expect(button("Save")?.hasAttribute("disabled")).toBe(true);
    await type("Role", "CEO");
    expect(button("Save")?.hasAttribute("disabled")).toBe(false);
    await type("Name", "  ");
    expect(button("Save")?.hasAttribute("disabled")).toBe(true);
  });

  it("says it failed and stays open", async () => {
    const onSave = vi.fn(async () => {
      throw new Error("no");
    });
    const { onClose } = show(onSave);
    await type("Role", "CEO");
    await act(async () => button("Save")?.click());
    expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't save. Try again.",
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  describe("other numbers, e-mails and profiles", () => {
    const withHandles: Contact = {
      ...contact,
      handles: [{ id: "h1", kind: "phone", value: "11933334444", label: "Comercial" }],
    };
    function showHandles(value: Contact = withHandles) {
      const onAddHandle = vi.fn(async () => {});
      const onRemoveHandle = vi.fn(async () => {});
      act(() =>
        root.render(
          <EditContactDialog
            contact={value}
            onSave={vi.fn(async () => {})}
            onClose={vi.fn()}
            onAddHandle={onAddHandle}
            onRemoveHandle={onRemoveHandle}
          />,
        ),
      );
      return { onAddHandle, onRemoveHandle };
    }

    it("is not offered without the actions to save them", () => {
      show(undefined, undefined, withHandles);
      expect(document.body.textContent).not.toContain("Other numbers, e-mails and profiles");
    });

    it("lists the ones the contact has, formatted, and removes one at once", async () => {
      const { onRemoveHandle } = showHandles();
      expect(document.body.textContent).toContain("+55 (11) 93333-4444");
      expect(document.body.textContent).toContain("Comercial");
      const remove = document.body.querySelector<HTMLButtonElement>(
        '[aria-label="Remove +55 (11) 93333-4444"]',
      );
      await act(async () => remove?.click());
      expect(onRemoveHandle).toHaveBeenCalledWith("h1");
    });

    it("adds a number with what it is, and waits for a usable one", async () => {
      const { onAddHandle } = showHandles();
      await type("New number", "123");
      expect(button("Add")?.hasAttribute("disabled")).toBe(true);
      await type("New number", "(11) 3030-4040");
      await type("What it is", "Recepção");
      await act(async () => button("Add")?.click());
      expect(onAddHandle).toHaveBeenCalledWith({
        contactId: "c1",
        kind: "phone",
        value: "(11) 3030-4040",
        label: "Recepção",
      });
      expect(field("New number")?.value).toBe("");
    });

    it("adds an e-mail when the kind is changed", async () => {
      const { onAddHandle } = showHandles();
      await chooseOption("Kind of address", "email", document.body);
      await type("New e-mail", "ana.pessoal@gmail.com");
      await act(async () => button("Add")?.click());
      expect(onAddHandle).toHaveBeenCalledWith({
        contactId: "c1",
        kind: "email",
        value: "ana.pessoal@gmail.com",
      });
    });
  });
});
