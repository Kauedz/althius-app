// @vitest-environment jsdom

import type { Contact } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { ContactsTable } from "./contacts-table";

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

const render = (contacts: Contact[]) =>
  act(() =>
    root.render(
      <MemoryRouter>
        <ContactsTable contacts={contacts} showCompany={false} />
      </MemoryRouter>,
    ),
  );

describe("ContactsTable", () => {
  it("marks a person waiting to be accepted into the committee", () => {
    render([
      contact({ committeeStatus: "suggested" }),
      contact({ id: "c-2", name: "Caio Lima", committeeStatus: "accepted" }),
      contact({ id: "c-3", name: "Ana Prado", committeeStatus: null }),
    ]);
    const rows = [...container.querySelectorAll("tbody tr")];
    expect(rows[0]?.textContent).toContain("Suggested");
    expect(rows[1]?.textContent).not.toContain("Suggested");
    expect(rows[2]?.textContent).not.toContain("Suggested");
  });

  it("says where an e-mail and a phone came from and how sure each is, when the person points at them", () => {
    render([
      contact({
        email: "rita@acme.com.br",
        phone: "+5511999990000",
        linkedinUrl: "https://linkedin.com/in/rita",
        provenance: {
          email: { source: "platform_ai", confidence: "verified" },
          phone: { source: "apollo", confidence: "probable" },
          linkedinUrl: { source: "manual", confidence: "unverified" },
        },
      }),
    ]);
    const titles = [...container.querySelectorAll("tbody [title]")].map((node) =>
      node.getAttribute("title"),
    );
    expect(titles).toEqual([
      "rita@acme.com.br · Althius Intelligence · verified",
      "+5511999990000 · Apollo · probable",
      "https://linkedin.com/in/rita · Added by hand · not verified",
    ]);
  });

  it("shows only the value when no origin was recorded, and never a supplier's internal name", () => {
    render([contact({ email: "rita@acme.com.br", provenance: null })]);
    const title = container.querySelector("tbody [title]")?.getAttribute("title");
    expect(title).toBe("rita@acme.com.br");
    expect(container.textContent).not.toMatch(/treg|composio|apify/i);
  });
});
