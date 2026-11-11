// @vitest-environment jsdom

import type { CompanyRegistry } from "@althius/contracts";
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

import { AccountRegistry } from "./account-registry";

const registry: CompanyRegistry = {
  legalName: "ACME CARGAS LTDA",
  tradeName: "ACME CARGAS",
  status: "ATIVA",
  openedAt: "2012-03-15",
  mainActivity: "Transporte rodoviário de carga",
  city: "SAO PAULO",
  state: "SP",
  email: "contato@acme.example",
  phone: "1133334444",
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

function setValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === label);

describe("AccountRegistry", () => {
  it("asks for the CNPJ when there is none", async () => {
    const onRefresh = vi.fn(async () => {});
    act(() =>
      root.render(
        <AccountRegistry
          legalIdentifier={null}
          registry={null}
          onRefresh={onRefresh}
          onClear={async () => {}}
        />,
      ),
    );
    expect(button("Look up")?.hasAttribute("disabled")).toBe(true);
    expect(container.textContent).toContain("Add the company's CNPJ to look it up.");
    const addBtn = button("Add CNPJ");
    expect(addBtn).not.toBeNull();
    const input = container.querySelector<HTMLInputElement>('input[aria-label="CNPJ"]');
    if (!input) throw new Error("CNPJ field missing");
    await act(async () => addBtn?.click());
    expect(document.activeElement).toBe(input);
    await act(async () => setValue(input, "11.222.333/0001-81"));
    expect(button("Look up")?.hasAttribute("disabled")).toBe(false);
    await act(async () => button("Look up")?.click());
    expect(onRefresh).toHaveBeenCalledWith("11.222.333/0001-81");
  });

  it("shows the registry data and refreshes with the saved CNPJ", async () => {
    const onClear = vi.fn(async () => {});
    const onRefresh = vi.fn(async () => {});
    act(() =>
      root.render(
        <AccountRegistry
          legalIdentifier="11222333000181"
          registry={registry}
          onRefresh={onRefresh}
          onClear={onClear}
        />,
      ),
    );
    const text = container.textContent ?? "";
    expect(text).toContain("ACME CARGAS LTDA");
    expect(text).toContain("ATIVA");
    expect(text).toContain("Transporte rodoviário de carga");
    expect(text).toContain("SAO PAULO");
    expect(text).toContain("11.222.333/0001-81");
    expect(text).toContain("contato@acme.example");
    expect(text).toContain("(11) 3333-4444");
    await act(async () => button("Refresh")?.click());
    expect(onRefresh).toHaveBeenCalledWith(undefined);
  });

  it("says so when the lookup fails", async () => {
    const onClear = vi.fn(async () => {});
    const onRefresh = vi.fn(async () => {
      throw new Error("nope");
    });
    act(() =>
      root.render(
        <AccountRegistry
          legalIdentifier="11222333000181"
          registry={registry}
          onRefresh={onRefresh}
          onClear={onClear}
        />,
      ),
    );
    await act(async () => button("Refresh")?.click());
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });
  it("removes the result so another CNPJ can be looked up", async () => {
    const onClear = vi.fn(async () => {});
    act(() =>
      root.render(
        <AccountRegistry
          legalIdentifier="11222333000181"
          registry={registry}
          onRefresh={async () => {}}
          onClear={onClear}
        />,
      ),
    );
    await act(async () => button("Remove")?.click());
    expect(onClear).toHaveBeenCalled();
  });
});
