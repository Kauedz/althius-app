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

import { AccountSite } from "./account-site";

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

const show = (node: ReactNode) => act(async () => root.render(node));
const byLabel = (label: string) =>
  container.querySelector<HTMLElement>(`[aria-label="${label}"]`) ?? undefined;
const click = (element: Element | undefined) =>
  act(async () => {
    (element as HTMLElement | undefined)?.click();
  });

/** React tracks the value itself, so a typed value goes in through the native setter. */
async function type(input: HTMLInputElement | undefined, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, value);
    input?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("AccountSite", () => {
  it("offers to add a site when the account has none, and saves what is typed", async () => {
    const onSave = vi.fn(async () => undefined);
    await show(<AccountSite domain={null} onSave={onSave} />);
    expect(container.querySelector("a")).toBeNull();
    await click(container.querySelector("button") ?? undefined);
    await type(byLabel("Site") as HTMLInputElement | undefined, "https://www.acme.example/x");
    await click(byLabel("Save site"));
    expect(onSave).toHaveBeenCalledWith("https://www.acme.example/x");
  });

  it("links the site and changes it from the pencil", async () => {
    const onSave = vi.fn(async () => undefined);
    await show(<AccountSite domain="acme.example" onSave={onSave} />);
    expect(container.querySelector("a")?.getAttribute("href")).toBe("https://acme.example");
    await click(byLabel("Edit site"));
    const input = byLabel("Site") as HTMLInputElement | undefined;
    expect(input?.value).toBe("acme.example");
    await type(input, "novo.example");
    await click(byLabel("Save site"));
    expect(onSave).toHaveBeenCalledWith("novo.example");
  });

  it("removes the site, and removes it when the field is emptied", async () => {
    const onSave = vi.fn(async () => undefined);
    await show(<AccountSite domain="acme.example" onSave={onSave} />);
    await click(byLabel("Remove site"));
    expect(onSave).toHaveBeenLastCalledWith(null);
    await click(byLabel("Edit site"));
    await type(byLabel("Site") as HTMLInputElement | undefined, "  ");
    await click(byLabel("Save site"));
    expect(onSave).toHaveBeenLastCalledWith(null);
  });

  it("keeps the field open and says so when the server refuses the site", async () => {
    const onSave = vi.fn(async () => {
      throw new Error("refused");
    });
    await show(<AccountSite domain="acme.example" onSave={onSave} />);
    await click(byLabel("Edit site"));
    await type(byLabel("Site") as HTMLInputElement | undefined, "taken.example");
    await click(byLabel("Save site"));
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(byLabel("Site")).toBeDefined();
  });

  it("cannot be changed on an archived account", async () => {
    await show(<AccountSite domain="acme.example" archived onSave={vi.fn()} />);
    expect(byLabel("Edit site")).toBeUndefined();
    await show(<AccountSite domain={null} archived onSave={vi.fn()} />);
    expect(container.querySelector("button")).toBeNull();
  });
});
