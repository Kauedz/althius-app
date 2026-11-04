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

import { AccountCommittee } from "./account-committee";

const contact = (overrides: Partial<Contact>): Contact => ({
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

function render(contacts: Contact[], onDecide = vi.fn(async () => {})) {
  act(() => root.render(<AccountCommittee contacts={contacts} onDecide={onDecide} />));
  return onDecide;
}

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === label);

describe("AccountCommittee", () => {
  it("shows suggested contacts with Accept and Discard", async () => {
    const onDecide = render([
      contact({
        id: "c-9",
        name: "Paulo Lima",
        committeeRole: "champion",
        committeeStatus: "suggested",
      }),
    ]);
    expect(container.textContent).toContain("Paulo Lima");
    expect(container.textContent).toContain("Champion");
    await act(async () => button("Accept")?.click());
    expect(onDecide).toHaveBeenCalledWith("c-9", "accepted");
    await act(async () => button("Discard")?.click());
    expect(onDecide).toHaveBeenCalledWith("c-9", "discarded");
  });

  it("groups the accepted ones by role", () => {
    render([
      contact({
        id: "c-1",
        name: "Ana",
        committeeRole: "decision_maker",
        committeeStatus: "accepted",
      }),
      contact({ id: "c-2", name: "Bia", committeeRole: "champion", committeeStatus: "accepted" }),
      contact({
        id: "c-3",
        name: "Caio",
        committeeRole: "decision_maker",
        committeeStatus: "accepted",
      }),
    ]);
    const groups = [...container.querySelectorAll("section")].map((group) => group.textContent);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toContain("Decision maker");
    expect(groups[0]).toContain("Ana");
    expect(groups[0]).toContain("Caio");
    expect(groups[1]).toContain("Champion");
    expect(groups[1]).toContain("Bia");
    expect(container.textContent).not.toContain("Accept");
  });

  it("shows the empty state when no one is in the committee yet", () => {
    render([]);
    expect(container.textContent).toContain("No one in the committee");
  });
});
