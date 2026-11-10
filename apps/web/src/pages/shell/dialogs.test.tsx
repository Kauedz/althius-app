// @vitest-environment jsdom

import type { AccountItem } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    useLingui: () => ({ t }),
    Trans: ({ children }: { children: ReactNode }) => children,
    Plural: ({ value, one, other }: { value: number; one: string; other: string }) =>
      (value === 1 ? one : other).replace("#", String(value)),
  };
});

import { NewSpaceDialog } from "./dialogs";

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

function button(text: string) {
  const found = [...document.querySelectorAll("button")].find(
    (element) => element.textContent === text,
  );
  if (!found) throw new Error(`No button ${text}`);
  return found;
}

describe("NewSpaceDialog", () => {
  it("shows credit explainer only on step 1 (name step) and not on step 2 (items step)", async () => {
    const onCreate = vi.fn().mockResolvedValue("space_123");
    const mockItem: AccountItem = {
      kind: "skill",
      id: "skill_1",
      name: "Assistant Skill",
      availability: { allSpaces: true, spaceIds: [] },
    };
    const loadItems = vi.fn().mockResolvedValue([mockItem]);
    const chooseItems = vi.fn().mockResolvedValue(undefined);
    const onDone = vi.fn();
    const onCancel = vi.fn();

    await act(async () => {
      root.render(
        <NewSpaceDialog
          onCancel={onCancel}
          onCreate={onCreate}
          loadItems={loadItems}
          chooseItems={chooseItems}
          onDone={onDone}
        />,
      );
    });

    const creditText = "Activity here uses the workspace's credits.";

    // Step 1: should contain credit explainer
    expect(document.body.textContent).toContain("New space");
    expect(document.body.textContent).toContain(creditText);

    // Enter name and advance to Step 2
    const input = document.querySelector<HTMLInputElement>("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        input,
        "Support Space",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const createButton = button("Create space");
    await act(async () => {
      createButton.click();
    });

    // Step 2: "What can this space use?" appears, creditText does not
    expect(document.body.textContent).toContain("What can this space use?");
    expect(document.body.textContent).not.toContain(creditText);
  });
});
