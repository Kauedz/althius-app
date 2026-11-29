// @vitest-environment jsdom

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

vi.mock("../accounts/account-page", () => ({
  AccountPage: ({ accountId }: { accountId: string }) => (
    <div data-testid="account-page">{accountId}</div>
  ),
}));
vi.mock("../accounts/accounts-page", () => ({
  AccountsPage: () => <div data-testid="accounts-page" />,
}));
vi.mock("../hub/hub-page", () => ({
  HubPage: () => <div data-testid="hub-page" />,
}));
vi.mock("../approvals/approvals-page", () => ({
  ApprovalsPage: () => <div data-testid="approvals-page" />,
}));
vi.mock("../marketing/marketing-page", () => ({
  MarketingPage: () => <div data-testid="marketing-page" />,
}));
vi.mock("../signals/signals-page", () => ({
  SignalsPage: () => <div data-testid="signals-page" />,
}));
vi.mock("../sequences/sequences-page", () => ({
  SequencesPage: () => <div data-testid="sequences-page" />,
}));
vi.mock("../sequences/sequence-page", () => ({
  SequencePage: ({ sequenceId }: { sequenceId: string }) => (
    <div data-testid="sequence-page">{sequenceId}</div>
  ),
}));

import { ModulePage } from "./module-page";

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

async function show(
  module: "accounts" | "hub" | "sequences" | "signals" | "approvals",
  onOpenNavigation = vi.fn(),
  path = "/app/contas",
) {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <ModulePage module={module} onOpenNavigation={onOpenNavigation} />
      </MemoryRouter>,
    ),
  );
  return onOpenNavigation;
}

describe("ModulePage", () => {
  it.each([
    ["accounts", "Accounts and Contacts"],
    ["hub", "Hub"],
    ["sequences", "Sequences"],
    ["approvals", "Approvals"],
    ["signals", "Signals"],
  ] as const)("titles the %s module", async (module, title) => {
    await show(module);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelector("h1")?.textContent).toBe(title);
  });

  it.each(["accounts", "hub", "sequences", "approvals", "signals"] as const)(
    "draws the %s title in plain ink beside its icon",
    async (module) => {
      await show(module);
      const heading = container.querySelector("h1");
      expect(heading?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      const title = heading?.querySelector("span.text-foreground");
      expect(title?.textContent).toBe(heading?.textContent);
      expect(heading?.innerHTML).not.toContain("gradient");
    },
  );

  it.each(["sequences", "signals"] as const)(
    "shows the title and the first-visit tip for %s",
    async (module) => {
      sessionStorage.clear();
      await show(module);
      expect(container.querySelector("h1")?.textContent).toBe(
        module === "sequences" ? "Sequences" : "Signals",
      );
      expect(container.querySelector(`[data-testid="first-visit-tip-${module}"]`)).not.toBeNull();
      expect(container.querySelector('[data-testid="accounts-page"]')).toBeNull();
    },
  );

  it("opens the account page for an address with an account id", async () => {
    await show("accounts", vi.fn(), "/app/contas/acc-9");
    expect(container.querySelector('[data-testid="account-page"]')?.textContent).toBe("acc-9");
    expect(container.querySelector('[data-testid="accounts-page"]')).toBeNull();
  });

  it("keeps the module title and shows the accounts page", async () => {
    await show("accounts");
    expect(container.querySelector("h1")?.textContent).toBe("Accounts and Contacts");
    expect(container.querySelector('[data-testid="accounts-page"]')).not.toBeNull();
  });

  it("keeps the module title and shows the hub page", async () => {
    await show("hub", vi.fn(), "/app/hub");
    expect(container.querySelector("h1")?.textContent).toBe("Hub");
    expect(container.querySelector('[data-testid="hub-page"]')).not.toBeNull();
  });

  it("opens the navigation from the phone menu button", async () => {
    const onOpenNavigation = await show("signals");
    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Open navigation"]',
    );
    expect(button).not.toBeNull();
    await act(async () => button?.click());
    expect(onOpenNavigation).toHaveBeenCalledOnce();
  });
});

describe("ModulePage sequences", () => {
  it("opens the signals page", async () => {
    await show("signals", vi.fn(), "/app/sinais");
    expect(container.querySelector('[data-testid="signals-page"]')).not.toBeNull();
  });

  it("opens the approvals page", async () => {
    await show("approvals", vi.fn(), "/app/aprovacoes");
    expect(container.querySelector('[data-testid="approvals-page"]')).not.toBeNull();
  });

  it("opens a sequence's own page for an address with its id", async () => {
    await show("sequences", vi.fn(), "/app/sequencias/seq-9");
    expect(container.querySelector('[data-testid="sequence-page"]')?.textContent).toBe("seq-9");
    expect(container.querySelector('[data-testid="sequences-page"]')).toBeNull();
  });

  it("opens the sequences page", async () => {
    await show("sequences", vi.fn(), "/app/sequencias");
    expect(container.querySelector('[data-testid="sequences-page"]')).not.toBeNull();
  });
});
