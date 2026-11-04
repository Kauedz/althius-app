// @vitest-environment jsdom

import type { Contact, Interaction } from "@althius/contracts";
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

import { AccountInteractions } from "./account-interactions";

const interaction = (overrides: Partial<Interaction>): Interaction => ({
  id: "i-1",
  accountId: "acc-1",
  contactId: null,
  kind: "call",
  occurredAt: "2026-10-20T00:00:00.000Z",
  note: null,
  ...overrides,
});

const contact: Contact = {
  id: "c-1",
  accountId: "acc-1",
  accountName: "Acme Cargas",
  name: "Rita Souza",
  role: null,
  email: null,
  phone: null,
  linkedinUrl: null,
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

function render(props: Partial<Parameters<typeof AccountInteractions>[0]> = {}) {
  act(() =>
    root.render(
      <AccountInteractions
        accountId="acc-1"
        interactions={[]}
        contacts={[contact]}
        archived={false}
        onCreate={vi.fn()}
        {...props}
      />,
    ),
  );
}

describe("AccountInteractions", () => {
  it("lists interactions in the order given, naming the contact", () => {
    render({
      interactions: [
        interaction({ id: "i-2", kind: "meeting", contactId: "c-1" }),
        interaction({ id: "i-1", kind: "email_sent", note: "Sent the proposal" }),
      ],
    });
    const items = [...container.querySelectorAll("li")].map((item) => item.textContent ?? "");
    expect(items).toHaveLength(2);
    expect(items[0]).toContain("Meeting");
    expect(items[0]).toContain("Rita Souza");
    expect(items[1]).toContain("Email sent");
    expect(items[1]).toContain("Sent the proposal");
  });

  it("shows the empty state for no interactions", () => {
    render();
    expect(container.textContent).toContain("No interactions");
  });

  it("adds one from the form", async () => {
    const onCreate = vi.fn(async () => {});
    render({ onCreate });
    const kind = container.querySelector<HTMLSelectElement>('select[aria-label="Type"]');
    if (!kind) throw new Error("type select missing");
    await act(async () => {
      kind.value = "meeting";
      kind.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const add = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Add",
    );
    await act(async () => add?.click());
    expect(onCreate).toHaveBeenCalledWith({ accountId: "acc-1", kind: "meeting" });
  });

  it("hides the form for an archived account", () => {
    render({ archived: true });
    expect(container.querySelector("form")).toBeNull();
  });
});
