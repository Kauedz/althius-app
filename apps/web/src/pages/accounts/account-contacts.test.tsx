// @vitest-environment jsdom

import type { Account, Contact } from "@althius/contracts";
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

import { AccountContacts } from "./account-contacts";

const account = { id: "acc-1", name: "Acme Cargas" } as Account;
const contact = (overrides: Partial<Contact>): Contact => ({
  id: "c-1",
  accountId: "acc-1",
  accountName: "Acme Cargas",
  name: "Rita Souza",
  role: "Compras",
  email: null,
  phone: null,
  linkedinUrl: null,
  committeeRole: null,
  committeeStatus: null,
  createdAt: "",
  ...overrides,
});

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

function setValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("AccountContacts", () => {
  it("lists the contacts without repeating the company", () => {
    act(() =>
      root.render(
        <AccountContacts
          account={account}
          contacts={[contact({})]}
          onCreate={vi.fn()}
          onUpdate={vi.fn()}
          onDelete={vi.fn()}
        />,
      ),
    );
    expect(container.textContent).toContain("Rita Souza");
    expect(container.querySelector("table")?.textContent).not.toContain("Acme Cargas");
  });

  it("warns while no contact can be reached, and stops once one can", () => {
    const render = (contacts: Contact[]) =>
      act(() =>
        root.render(
          <AccountContacts
            account={account}
            contacts={contacts}
            onCreate={vi.fn()}
            onUpdate={vi.fn()}
            onDelete={vi.fn()}
          />,
        ),
      );
    const warning = "a sequence cannot start";
    render([contact({ phone: "+55 11 98765-4321" })]);
    expect(container.textContent).toContain(warning);
    render([contact({ phone: "+55 11 98765-4321", whatsappStatus: "valid" })]);
    expect(container.textContent).not.toContain(warning);
    render([contact({ email: "rita@acme.com.br" })]);
    expect(container.textContent).not.toContain(warning);
  });

  it("edits a contact of the account", async () => {
    const onUpdate = vi.fn(async () => {});
    act(() =>
      root.render(
        <AccountContacts
          account={account}
          contacts={[contact({})]}
          onCreate={vi.fn()}
          onUpdate={onUpdate}
          onDelete={vi.fn()}
        />,
      ),
    );
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Edit Rita Souza"]')?.click(),
    );
    const role = document.body.querySelector<HTMLInputElement>('input[aria-label="Role"]');
    if (!role) throw new Error("role field missing");
    await act(async () => setValue(role, "CEO"));
    const save = [...document.body.querySelectorAll("button")].find(
      (b) => b.textContent === "Save",
    );
    await act(async () => save?.click());
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: "c-1", role: "CEO" }));
  });

  it("shows the empty state for no contacts", () => {
    act(() =>
      root.render(
        <AccountContacts
          account={account}
          contacts={[]}
          onCreate={vi.fn()}
          onUpdate={vi.fn()}
          onDelete={vi.fn()}
        />,
      ),
    );
    expect(container.textContent).toContain("No contacts yet");
  });

  it("creates a contact already attached to this account", async () => {
    const onCreate = vi.fn(async () => {});
    act(() =>
      root.render(
        <AccountContacts
          account={account}
          contacts={[]}
          onCreate={onCreate}
          onUpdate={vi.fn()}
          onDelete={vi.fn()}
        />,
      ),
    );
    const open = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("New contact"),
    );
    await act(async () => open?.click());
    const name = document.body.querySelector<HTMLInputElement>('input[aria-label="Name"]');
    if (!name) throw new Error("name field missing");
    await act(async () => setValue(name, "Paulo"));
    const submit = [...document.body.querySelectorAll("button")].find(
      (button) => button.textContent === "Create",
    );
    await act(async () => submit?.click());
    expect(onCreate).toHaveBeenCalledWith({ accountId: "acc-1", name: "Paulo" });
  });

  it("deletes a contact of the account only after the person confirms", async () => {
    const onDelete = vi.fn(async () => {});
    act(() =>
      root.render(
        <AccountContacts
          account={account}
          contacts={[contact({}), contact({ id: "c-2", name: "Paulo Dias" })]}
          onCreate={vi.fn()}
          onUpdate={vi.fn()}
          onDelete={onDelete}
        />,
      ),
    );
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Delete Rita Souza"]')?.click(),
    );
    expect(onDelete).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Delete Rita Souza?");
    const confirm = [...document.body.querySelectorAll("button")].find(
      (button) => button.textContent === "Delete",
    );
    await act(async () => confirm?.click());
    expect(onDelete).toHaveBeenCalledWith(["c-1"]);
  });

  it("keeps the contact when the person cancels", async () => {
    const onDelete = vi.fn(async () => {});
    act(() =>
      root.render(
        <AccountContacts
          account={account}
          contacts={[contact({})]}
          onCreate={vi.fn()}
          onUpdate={vi.fn()}
          onDelete={onDelete}
        />,
      ),
    );
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Delete Rita Souza"]')?.click(),
    );
    const cancel = [...document.body.querySelectorAll("button")].find(
      (button) => button.textContent === "Cancel",
    );
    await act(async () => cancel?.click());
    expect(onDelete).not.toHaveBeenCalled();
  });
});
