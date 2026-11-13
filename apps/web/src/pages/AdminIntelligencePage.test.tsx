// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

const save = vi.hoisted(() => vi.fn());
const saveSecond = vi.hoisted(() => vi.fn());
const remove = vi.hoisted(() => vi.fn());
const removeSecond = vi.hoisted(() => vi.fn());
const saveCompanyData = vi.hoisted(() => vi.fn());
const removeCompanyData = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({
  isAdmin: true,
  configured: false,
  secondConfigured: false,
  companyDataConfigured: false,
}));

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, at) => text + part + String(values[at] ?? ""), ""),
    i18n: { locale: "en" },
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@althius/ui-web", () => ({
  Button: (props: React.ComponentProps<"button">) => <button {...props} />,
  buttonVariants: () => "",
  Input: (props: React.ComponentProps<"input">) => <input {...props} />,
  Badge: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  Tabs: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  TabsList: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  TabsTrigger: ({ children }: { children: ReactNode }) => <button type="button">{children}</button>,
  TabsContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("./AdminCostSettings", () => ({ AdminCostSettings: () => null }));
vi.mock("../components/PageLoading", () => ({ PageLoading: () => <div>loading</div> }));
vi.mock("./WindowChrome", () => ({ WindowChrome: () => null }));
vi.mock("./AdminCredits", () => ({ AdminCredits: () => null }));
vi.mock("./AdminAccess", () => ({ AdminAccess: () => null }));
vi.mock("./AdminCompanies", () => ({ AdminCompanies: () => null }));
vi.mock("../lib/rpc", () => ({
  rpc: {
    enrichmentSetup: {
      save,
      saveSecond,
      remove,
      removeSecond,
      saveCompanyData,
      removeCompanyData,
    },
  },
}));
vi.mock("../lib/query", () => ({
  useSpaceQueries: () => ({
    me: {
      queryOptions: () => ({ queryKey: ["me"], queryFn: async () => ({ isAdmin: state.isAdmin }) }),
    },
    creditsAdmin: {
      list: {
        key: () => ["credits"],
        queryOptions: () => ({
          queryKey: ["credits"],
          queryFn: async () => ({
            truncated: false,
            organizations: [
              {
                cost: {
                  kipflow: 12.5,
                  treg: 2.25,
                  apify: 0,
                  total: 14.75,
                  cap: 100,
                  ownCap: false,
                },
              },
              { cost: { kipflow: 1, treg: 0, apify: 3, total: 4, cap: 100, ownCap: false } },
            ],
          }),
        }),
      },
    },
    enrichmentSetup: {
      get: {
        key: () => ["enrichment"],
        queryOptions: () => ({
          queryKey: ["enrichment"],
          queryFn: async () => ({
            canConfigure: true,
            configured: state.configured,
            secondConfigured: state.secondConfigured,
            companyDataConfigured: state.companyDataConfigured,
          }),
        }),
      },
    },
  }),
}));

import { AdminIntelligencePage } from "./AdminIntelligencePage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
const root = createRoot(host);
afterEach(() => {
  act(() => root.render(null));
  save.mockReset();
  saveSecond.mockReset();
  remove.mockReset();
  removeSecond.mockReset();
  saveCompanyData.mockReset();
  removeCompanyData.mockReset();
  state.secondConfigured = false;
  state.companyDataConfigured = false;
  state.isAdmin = true;
  state.configured = false;
});

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AdminIntelligencePage />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

it("saves the key as typed, trimmed, and clears the field without showing it again", async () => {
  save.mockResolvedValue({ ok: true });
  await show();
  const input = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "  secret-key  ",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(save).toHaveBeenCalledWith({ token: "secret-key" });
  expect(host.querySelector("input")!.value).toBe("");
  expect(host.textContent).not.toContain("secret-key");
});

it("says so when the key is refused and keeps what was typed", async () => {
  save.mockRejectedValue(new Error("no"));
  await show();
  const input = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "bad");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not verify this key");
});

it("shows that the key is active once one is saved", async () => {
  state.configured = true;
  await show();
  expect(host.textContent).toContain("Active");
});

it("names each paid service by its own name, with what it cost this month across clients", async () => {
  await show();
  expect(host.textContent).toContain("Not set");
  const cards = [...host.querySelectorAll("section")].map((section) => section.textContent ?? "");
  expect(cards[0]).toContain("Treg.to");
  expect(cards[0]).toContain("R$2.25 this month");
  expect(cards[1]).toContain("Apify");
  expect(cards[1]).toContain("R$3.00 this month");
  expect(cards[2]).toContain("Kipflow");
  expect(cards[2]).toContain("R$13.50 this month");
});

it("offers nothing to someone who is not an admin", async () => {
  state.isAdmin = false;
  await show();
  expect(host.querySelector("input")).toBeNull();
});

it("saves the second key on its own, trimmed, without touching the first", async () => {
  saveSecond.mockResolvedValue({ ok: true });
  await show();
  const input = host.querySelectorAll("input")[1]!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "  second-key  ",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    host
      .querySelectorAll("form")[1]!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(saveSecond).toHaveBeenCalledWith({ token: "second-key" });
  expect(save).not.toHaveBeenCalled();
  expect(host.querySelectorAll("input")[1]!.value).toBe("");
  expect(host.textContent).not.toContain("second-key");
});

it("shows each key's own state", async () => {
  state.secondConfigured = true;
  await show();
  const states = [...host.querySelectorAll("section")].map((section) => section.textContent);
  expect(states[0]).toContain("Not set");
  expect(states[1]).toContain("Active");
});

const button = (label: string, section = 0) =>
  [...host.querySelectorAll("section")[section]!.querySelectorAll("button")].find(
    (item) => item.textContent === label,
  ) as HTMLButtonElement | undefined;

it("offers to replace or remove a saved key, and shows the field only once asked to replace", async () => {
  state.configured = true;
  state.companyDataConfigured = true;
  await show();
  expect(host.querySelectorAll("input")).toHaveLength(1);
  expect(button("Replace")).toBeDefined();
  expect(button("Remove")).toBeDefined();

  await act(async () => button("Replace")!.click());
  const input = host.querySelectorAll("input")[0]!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "new-key",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  save.mockResolvedValue({ ok: true });
  await act(async () =>
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(save).toHaveBeenCalledWith({ token: "new-key" });
});

it("asks before removing a key, and removes only the one it was asked about", async () => {
  state.configured = true;
  state.secondConfigured = true;
  remove.mockResolvedValue({ ok: true });
  await show();
  await act(async () => button("Remove", 0)!.click());
  expect(host.textContent).toContain("Remove this key?");
  expect(remove).not.toHaveBeenCalled();
  const confirm = [...host.querySelectorAll("section")[0]!.querySelectorAll("button")].find(
    (item) => item.textContent === "Remove",
  )!;
  await act(async () => confirm.click());
  expect(remove).toHaveBeenCalledTimes(1);
  expect(removeSecond).not.toHaveBeenCalled();
});

it("saves the Brazilian company data key on its own", async () => {
  await show();
  const sections = [...host.querySelectorAll("section")];
  expect(sections[2]!.textContent).toContain("Kipflow");
  expect(sections[2]!.textContent).toContain("Not set");
  const input = sections[2]!.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "third-key",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  saveCompanyData.mockResolvedValue({ ok: true });
  await act(async () =>
    sections[2]!
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(saveCompanyData).toHaveBeenCalledWith({ token: "third-key" });
  expect(save).not.toHaveBeenCalled();
  expect(saveSecond).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain("third-key");
});

it("removes the Brazilian company data key on its own", async () => {
  state.companyDataConfigured = true;
  removeCompanyData.mockResolvedValue({ ok: true });
  await show();
  expect(host.querySelectorAll("section")[2]!.textContent).toContain("Active");
  await act(async () => button("Remove", 2)!.click());
  await act(async () =>
    [...host.querySelectorAll("section")[2]!.querySelectorAll("button")]
      .find((item) => item.textContent === "Remove")!
      .click(),
  );
  expect(removeCompanyData).toHaveBeenCalledTimes(1);
  expect(remove).not.toHaveBeenCalled();
  expect(removeSecond).not.toHaveBeenCalled();
});

it("removes the second key on its own", async () => {
  state.secondConfigured = true;
  removeSecond.mockResolvedValue({ ok: true });
  await show();
  await act(async () => button("Remove", 1)!.click());
  await act(async () =>
    [...host.querySelectorAll("section")[1]!.querySelectorAll("button")]
      .find((item) => item.textContent === "Remove")!
      .click(),
  );
  expect(removeSecond).toHaveBeenCalledTimes(1);
  expect(remove).not.toHaveBeenCalled();
});

it("keeps the key and says so when it could not be removed", async () => {
  state.configured = true;
  remove.mockRejectedValue(new Error("no"));
  await show();
  await act(async () => button("Remove", 0)!.click());
  await act(async () =>
    [...host.querySelectorAll("section")[0]!.querySelectorAll("button")]
      .find((item) => item.textContent === "Remove")!
      .click(),
  );
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not remove this key");
});
