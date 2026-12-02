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

import { ImportDialog } from "./import-dialog";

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

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
}

async function open(onImport = vi.fn()) {
  await act(async () =>
    root.render(<ImportDialog open onOpenChange={vi.fn()} onImport={onImport} />),
  );
  return onImport;
}

async function choose(content: string) {
  const input = document.body.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File([content], "accounts.csv", { type: "text/csv" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}

const button = (name: string) =>
  [...document.body.querySelectorAll("button")].find((b) => b.textContent === name) as
    | HTMLButtonElement
    | undefined;

describe("ImportDialog", () => {
  it("keeps Import disabled until a valid file is chosen", async () => {
    await open();
    expect(button("Import")?.disabled).toBe(true);
    await choose("Company,Website\nAcme,acme.example\n");
    expect(button("Import")?.disabled).toBe(false);
  });

  it("sends the parsed rows and shows created, existing and rejected counts", async () => {
    const onImport = await open(
      vi.fn(async () => ({
        created: 2,
        existing: 1,
        rejected: [{ row: 3, reason: "Missing name" }],
      })),
    );
    await choose("Company,Website\nAcme,acme.example\nBeta,beta.example\n");
    await act(async () => button("Import")?.click());
    await settle();
    expect(onImport).toHaveBeenCalledWith([
      { name: "Acme", domain: "acme.example" },
      { name: "Beta", domain: "beta.example" },
    ]);
    const text = document.body.textContent ?? "";
    expect(text).toContain("2 created");
    expect(text).toContain("1 already existed");
    expect(text).toContain("1 rejected");
    expect(text).toContain("Row 3: Missing name");
  });

  it("explains a file that cannot be read and does not send it", async () => {
    const onImport = await open();
    await choose("Website\nacme.example\n");
    expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(
      "The file needs a Company or Name column.",
    );
    expect(button("Import")?.disabled).toBe(true);
    expect(onImport).not.toHaveBeenCalled();
  });

  it("shows an error when the import fails and keeps the dialog open", async () => {
    await open(
      vi.fn(async () => {
        throw new Error("down");
      }),
    );
    await choose("Company\nAcme\n");
    await act(async () => button("Import")?.click());
    await settle();
    expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't import. Try again.",
    );
  });

  it("shows template download button and gates B2C/unmatched rows behind explicit opt-in during preview", async () => {
    const onImport = vi.fn(async () => ({
      created: 2,
      existing: 0,
      contactsCreated: 1,
      contactsExisting: 0,
      rejected: [],
    }));
    const onPreview = vi.fn(async () => ({
      summary: {
        total: 2,
        receitaActive: 1,
        receitaInactive: 0,
        existingAccounts: 0,
        notFoundReceita: 1,
        invalid: 0,
        contactsTotal: 1,
      },
      items: [
        {
          row: 1,
          inputName: "Alpha Logistica",
          status: "receita_active" as const,
          matchedBy: "cnpj" as const,
          enrichedRow: {
            name: "Alpha Logistica",
            cnpj: "11222333000181",
            domain: "alphalog.com.br",
            state: "SP",
            contactName: "Ana",
          },
        },
        {
          row: 2,
          inputName: "Clinica B2C",
          status: "not_found_receita" as const,
          matchedBy: null,
          enrichedRow: { name: "Clinica B2C" },
        },
      ],
    }));

    await act(async () =>
      root.render(
        <ImportDialog open onOpenChange={vi.fn()} onImport={onImport} onPreview={onPreview} />,
      ),
    );
    expect(document.body.querySelector('[data-testid="import-download-template"]')).not.toBeNull();

    await choose(
      "empresa,cnpj,contato_nome\nAlpha Logistica,11.222.333/0001-81,Ana\nClinica B2C,,\n",
    );
    expect(onPreview).toHaveBeenCalledTimes(1);
    const summary = document.body.querySelector('[data-testid="import-preview-summary"]');
    expect(summary?.textContent).toContain("1 confirmed in Receita");
    expect(summary?.textContent).toContain("1 not found or inactive in Receita");

    // Opt in to include B2C/unmatched company
    const checkbox = document.body.querySelector<HTMLInputElement>(
      '[data-testid="import-include-unmatched"]',
    );
    expect(checkbox?.checked).toBe(false);
    await act(async () => {
      checkbox?.click();
    });
    expect(checkbox?.checked).toBe(true);

    await act(async () => button("Import")?.click());
    await settle();
    expect(onImport).toHaveBeenCalledWith([
      {
        name: "Alpha Logistica",
        cnpj: "11222333000181",
        domain: "alphalog.com.br",
        state: "SP",
        contactName: "Ana",
      },
      { name: "Clinica B2C" },
    ]);
  });
});
