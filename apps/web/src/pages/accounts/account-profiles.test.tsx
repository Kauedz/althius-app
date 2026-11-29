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

import { AccountProfileRows } from "./account-profiles";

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

const links = {
  instagram: "https://www.instagram.com/barravidros",
  x: null,
  linkedin: "https://www.linkedin.com/company/barra-vidros",
  facebook: null,
};

const show = (node: ReactNode) => act(async () => root.render(<dl>{node}</dl>));
const byLabel = (label: string) =>
  container.querySelector<HTMLElement>(`[aria-label="${label}"]`) ?? undefined;
const buttonNamed = (text: string) =>
  [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === text);
const click = (element: Element | undefined) =>
  act(async () => {
    (element as HTMLElement | undefined)?.click();
  });

async function type(input: HTMLInputElement | undefined, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, value);
    input?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("AccountProfileRows", () => {
  it("shows a row for each profile the account has, as the profile itself, and none for the others", async () => {
    await show(
      <AccountProfileRows links={links} archived={false} onSave={async () => undefined} />,
    );
    const anchors = [...container.querySelectorAll("a")];
    expect(anchors.map((a) => a.textContent)).toEqual(["@barravidros", "barra-vidros"]);
    expect(anchors.map((a) => a.getAttribute("href"))).toEqual([
      "https://www.instagram.com/barravidros",
      "https://www.linkedin.com/company/barra-vidros",
    ]);
    expect(container.textContent).not.toContain("Facebook");
    expect(container.textContent).toContain("Add profile");
  });

  it("changes a profile from the pencil, saving what is typed", async () => {
    const onSave = vi.fn(async () => undefined);
    await show(<AccountProfileRows links={links} archived={false} onSave={onSave} />);
    await click(byLabel("Edit Instagram"));
    await type(byLabel("Instagram") as HTMLInputElement | undefined, "@novo.perfil");
    await click(byLabel("Save Instagram"));
    expect(onSave).toHaveBeenCalledWith("instagram", "@novo.perfil");
  });

  it("takes a profile off with the bin", async () => {
    const onSave = vi.fn(async () => undefined);
    await show(<AccountProfileRows links={links} archived={false} onSave={onSave} />);
    await click(byLabel("Remove LinkedIn"));
    expect(onSave).toHaveBeenCalledWith("linkedin", null);
  });

  it("adds a profile the account lacks, offering only those it lacks", async () => {
    const onSave = vi.fn(async () => undefined);
    await show(<AccountProfileRows links={links} archived={false} onSave={onSave} />);
    await click(buttonNamed("Add profile"));
    expect(buttonNamed("Instagram")).toBeUndefined();
    expect(buttonNamed("X")).toBeDefined();
    expect(buttonNamed("Facebook")).toBeDefined();
    await click(buttonNamed("X"));
    await type(byLabel("X") as HTMLInputElement | undefined, "@barravidros");
    await click(byLabel("Save X"));
    expect(onSave).toHaveBeenCalledWith("x", "@barravidros");
  });

  it("says so when the server refuses the address, and keeps what was typed", async () => {
    const onSave = vi.fn(async () => {
      throw new Error("refused");
    });
    await show(<AccountProfileRows links={links} archived={false} onSave={onSave} />);
    await click(byLabel("Edit Instagram"));
    await type(byLabel("Instagram") as HTMLInputElement | undefined, "https://facebook.com/x");
    await click(byLabel("Save Instagram"));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "That is not an address of Instagram.",
    );
    expect((byLabel("Instagram") as HTMLInputElement).value).toBe("https://facebook.com/x");
  });

  it("only shows the profiles of an archived account", async () => {
    await show(<AccountProfileRows links={links} archived onSave={async () => undefined} />);
    expect(container.querySelectorAll("a")).toHaveLength(2);
    expect(byLabel("Edit Instagram")).toBeUndefined();
    expect(byLabel("Remove Instagram")).toBeUndefined();
    expect(container.textContent).not.toContain("Add profile");
  });

  it("shows nothing but the way to add when the account has no profile", async () => {
    await show(
      <AccountProfileRows links={undefined} archived={false} onSave={async () => undefined} />,
    );
    expect(container.querySelectorAll("a")).toHaveLength(0);
    expect(container.textContent).toContain("Add profile");
  });
});
