// @vitest-environment jsdom

import type { Account } from "@althius/contracts";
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

import { NewAccountDialog } from "./new-account-dialog";
import { NewContactDialog } from "./new-contact-dialog";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const field = (label: string) =>
  document.body.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`);

async function type(label: string, value: string) {
  const input = field(label) as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const button = (name: string) =>
  [...document.body.querySelectorAll("button")].find((b) => b.textContent === name) as
    | HTMLButtonElement
    | undefined;

const submit = () =>
  act(async () => {
    document.body
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

const account = (id: string, name: string): Account => ({
  id,
  spaceId: "s",
  name,
  domain: null,
  segment: null,
  fit: null,
  stage: "discovery",
  hotSignals: 0,
  lastSignal: null,
  lastContactAt: null,
  contactCount: 0,
  committee: [],
  createdByBotId: null,
  createdByUserId: null,
  archivedAt: null,
  createdAt: "",
  updatedAt: "",
});

describe("NewAccountDialog", () => {
  async function open(onCreate = vi.fn(async () => {}), onOpenChange = vi.fn()) {
    await act(async () =>
      root.render(<NewAccountDialog open onOpenChange={onOpenChange} onCreate={onCreate} />),
    );
    return { onCreate, onOpenChange };
  }

  it("requires a name", async () => {
    await open();
    expect(button("Create")?.disabled).toBe(true);
    await type("Name", "Acme");
    expect(button("Create")?.disabled).toBe(false);
  });

  it("submits the typed values and closes", async () => {
    const { onCreate, onOpenChange } = await open();
    await type("Name", "  Acme Cargas ");
    await type("Website", "acme.example");
    await type("Segment", "Logistics");
    await submit();
    expect(onCreate).toHaveBeenCalledWith({
      name: "Acme Cargas",
      domain: "acme.example",
      segment: "Logistics",
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("accepts a website with scheme and path and sends it as typed", async () => {
    const { onCreate } = await open();
    await type("Name", "Acme");
    await type("Website", "https://www.acme.example/pt");
    await submit();
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ domain: "https://www.acme.example/pt" }),
    );
  });

  it("keeps the dialog open and shows the error when saving fails", async () => {
    const onCreate = vi.fn(async () => {
      throw new Error("down");
    });
    const { onOpenChange } = await open(onCreate);
    await type("Name", "Acme");
    await submit();
    expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't save. Try again.",
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});

describe("NewContactDialog", () => {
  async function open(onCreate = vi.fn(async () => {}), onOpenChange = vi.fn()) {
    await act(async () =>
      root.render(
        <NewContactDialog
          open
          onOpenChange={onOpenChange}
          accounts={[account("a1", "Acme"), account("a2", "Beta")]}
          onCreate={onCreate}
        />,
      ),
    );
    return { onCreate, onOpenChange };
  }

  it("lets the person choose the account for a new contact", async () => {
    const { onCreate } = await open();
    const select = field("Account") as HTMLSelectElement;
    await act(async () => {
      select.value = "a2";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await type("Name", "Rita");
    await type("Email", "rita@beta.example");
    await submit();
    expect(onCreate).toHaveBeenCalledWith({
      accountId: "a2",
      name: "Rita",
      email: "rita@beta.example",
    });
  });

  it("requires a name and keeps the dialog open when saving fails", async () => {
    const onCreate = vi.fn(async () => {
      throw new Error("down");
    });
    const { onOpenChange } = await open(onCreate);
    expect(button("Create")?.disabled).toBe(true);
    await type("Name", "Rita");
    await submit();
    expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't save. Try again.",
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
