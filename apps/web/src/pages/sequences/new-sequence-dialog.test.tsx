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

import { chooseOption, closeMenu, optionValues } from "../../lib/select-test-utils";
import { NewSequenceDialog } from "./new-sequence-dialog";

const accounts = [
  { id: "acc-1", name: "Acme Cargas" },
  { id: "acc-2", name: "Beta Logística" },
];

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

function show(
  onCreate = vi.fn(async () => {}),
  onOpenChange = vi.fn(),
  shownAccounts: { id: string; name: string; reachable?: boolean }[] = accounts,
) {
  act(() =>
    root.render(
      <NewSequenceDialog
        open
        onOpenChange={onOpenChange}
        accounts={shownAccounts}
        onCreate={onCreate}
      />,
    ),
  );
  return { onCreate, onOpenChange };
}

const field = <T extends HTMLElement>(label: string) =>
  document.body.querySelector<T>(`[aria-label="${label}"]`);
const button = (label: string) =>
  [...document.body.querySelectorAll("button")].find((b) => b.textContent === label);

async function type(label: string, value: string) {
  const input = field<HTMLInputElement | HTMLTextAreaElement>(label);
  if (!input) throw new Error(`${label} field missing`);
  const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(prototype.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const choose = (label: string, value: string) => chooseOption(label, value);

describe("NewSequenceDialog", () => {
  it("asks for the account, a name and the first message", async () => {
    show();
    await optionValues("Account");
    const options = [...document.querySelectorAll('[role="option"]')].map(
      (option) => option.textContent,
    );
    expect(options).toEqual(["Acme Cargas", "Beta Logística"]);
    await closeMenu();
    for (const label of ["Name", "Channel", "Title", "Subject", "Message"]) {
      expect(field(label), label).not.toBeNull();
    }
  });

  it("starts on an account someone can be reached on and says which ones nobody can", async () => {
    const { onCreate } = show(undefined, undefined, [
      { id: "acc-1", name: "Acme Cargas", reachable: false },
      { id: "acc-2", name: "Beta Logística", reachable: true },
    ]);
    await optionValues("Account");
    const options = [...document.querySelectorAll('[role="option"]')];
    expect(options.map((option) => option.textContent)).toEqual([
      "Acme Cargas · no contact to reach",
      "Beta Logística",
    ]);
    expect(
      options[0]?.hasAttribute("disabled") || options[0]?.getAttribute("aria-disabled") === "true",
    ).toBe(true);
    await closeMenu();
    await type("Name", "Beta outreach");
    await type("Title", "Intro");
    await type("Subject", "Hello");
    await type("Message", "Hi there");
    await act(async () => button("Create")?.click());
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ accountId: "acc-2" }));
  });

  it("creates the sequence with its first message", async () => {
    const { onCreate } = show();
    await choose("Account", "acc-2");
    await type("Name", "Beta outreach");
    await type("Title", "Intro");
    await type("Subject", "Hello");
    await type("Message", "Hi there");
    await act(async () => button("Create")?.click());
    expect(onCreate).toHaveBeenCalledWith({
      accountId: "acc-2",
      name: "Beta outreach",
      steps: [{ channel: "email", title: "Intro", subject: "Hello", body: "Hi there" }],
    });
  });

  it("asks for no subject outside e-mail", async () => {
    const { onCreate } = show();
    await choose("Channel", "whatsapp");
    expect(field("Subject")).toBeNull();
    await type("Name", "Acme outreach");
    await type("Title", "Intro");
    await type("Message", "Oi!");
    await act(async () => button("Create")?.click());
    expect(onCreate).toHaveBeenCalledWith({
      accountId: "acc-1",
      name: "Acme outreach",
      steps: [{ channel: "whatsapp", title: "Intro", body: "Oi!" }],
    });
  });

  it("keeps Create off until the name, the title and the message are there", async () => {
    show();
    expect(button("Create")?.hasAttribute("disabled")).toBe(true);
    await type("Name", "Acme outreach");
    await type("Title", "Intro");
    await type("Subject", "Hello");
    expect(button("Create")?.hasAttribute("disabled")).toBe(true);
    await type("Message", "Hi there");
    expect(button("Create")?.hasAttribute("disabled")).toBe(false);
  });

  it("says it failed and stays open when creating fails", async () => {
    const onCreate = vi.fn(async () => {
      throw new Error("no");
    });
    const { onOpenChange } = show(onCreate);
    await type("Name", "Acme outreach");
    await type("Title", "Intro");
    await type("Subject", "Hello");
    await type("Message", "Hi there");
    await act(async () => button("Create")?.click());
    expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't do it. Try again.",
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("loads a 3-step ready template and creates all steps across multiple selected accounts", async () => {
    const { onCreate } = show();
    const templateBtn = document.body.querySelector<HTMLButtonElement>(
      '[data-testid="sequence-template-prospecting-3-steps"]',
    );
    expect(templateBtn).not.toBeNull();
    await act(async () => templateBtn?.click());

    const multiToggle = document.body.querySelector<HTMLButtonElement>(
      '[data-testid="sequence-multi-account-toggle"]',
    );
    await act(async () => multiToggle?.click());
    const betaChip = [...document.body.querySelectorAll("button")].find(
      (b) => b.textContent === "Beta Logística",
    );
    await act(async () => betaChip?.click());

    await act(async () => button("Create")?.click());
    expect(onCreate).toHaveBeenCalledTimes(2);
    expect(onCreate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        accountId: "acc-1",
        steps: expect.arrayContaining([
          expect.objectContaining({ channel: "email", title: "First touch" }),
          expect.objectContaining({ channel: "email", delayDays: 2 }),
          expect.objectContaining({ channel: "email", delayDays: 4 }),
        ]),
      }),
    );
    expect(onCreate).toHaveBeenNthCalledWith(2, expect.objectContaining({ accountId: "acc-2" }));
  });
});
