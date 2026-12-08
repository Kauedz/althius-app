import { act } from "react";

/** The select named by its label: the button that opens its menu; `index` picks among several with the same name. */
export function selectTrigger(
  label: string,
  scope: ParentNode = document,
  index = 0,
): HTMLElement | null {
  return scope.querySelectorAll<HTMLElement>(`button[aria-label="${label}"]`)[index] ?? null;
}

/** Closes the menu that is open, as the Escape key does. */
export async function closeMenu(): Promise<void> {
  const open = document.querySelector('[role="listbox"]');
  await act(async () => {
    open?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
}

/** The value chosen in the select named by its label. */
export function selectedValue(label: string, scope: ParentNode = document): string | undefined {
  return selectTrigger(label, scope)?.dataset.value;
}

/** What the select named by its label shows as chosen. */
export function selectedLabel(label: string, scope: ParentNode = document): string {
  return selectTrigger(label, scope)?.textContent?.trim() ?? "";
}

/** Opens the select named by its label and chooses the option with this value, the way a person does. */
export async function chooseOption(
  label: string,
  value: string,
  scope: ParentNode = document,
  index = 0,
): Promise<void> {
  const trigger = selectTrigger(label, scope, index);
  if (!trigger) throw new Error(`Missing select ${label}`);
  await act(async () => trigger.click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (entry) => entry.dataset.value === value,
  );
  if (!option) throw new Error(`Missing option ${value} in ${label}`);
  await act(async () => option.click());
}

/** The option with this value in the menu of the select named by its label, to look at it: its label and whether it can be chosen. */
export function openOption(
  value: string,
  label?: string,
  index = 0,
): { label: string; disabled: boolean } | undefined {
  // Read inside the menu that belongs to the select just opened, not the
  // whole document: a menu that is closing keeps its popup mounted while it
  // exits, and a document-wide first match can read that stale menu's option
  // instead of the open one. Without a label there is no trigger to follow,
  // so fall back to the whole document as before.
  const trigger = label ? selectTrigger(label, document, index) : null;
  const id = trigger?.getAttribute("aria-controls");
  const listbox = id ? document.getElementById(id) : null;
  const scope = listbox ?? document;
  const option = [...scope.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (entry) => entry.dataset.value === value,
  );
  return option
    ? {
        label: option.textContent?.trim() ?? "",
        disabled:
          option.hasAttribute("data-disabled") || option.getAttribute("aria-disabled") === "true",
      }
    : undefined;
}

/** The values the select named by its label offers, in order; it opens the menu and leaves it open. */
export async function optionValues(label: string, scope: ParentNode = document): Promise<string[]> {
  const trigger = selectTrigger(label, scope);
  if (!trigger) throw new Error(`Missing select ${label}`);
  await act(async () => trigger.click());
  return [...document.querySelectorAll<HTMLElement>('[role="option"]')].map(
    (entry) => entry.dataset.value ?? "",
  );
}
