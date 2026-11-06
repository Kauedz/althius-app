// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ grant: vi.fn(), setAllowance: vi.fn() }));
const state = vi.hoisted(() => ({
  allowance: 100,
  truncated: false,
  failing: false,
  pending: false,
}));

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@althius/ui-web", () => ({
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: React.ComponentProps<"button"> & { variant?: string; size?: string }) => <button {...props} />,
  Input: (props: React.ComponentProps<"input">) => <input {...props} />,
}));
vi.mock("../components/PageLoading", () => ({ PageLoading: () => <div>loading</div> }));
vi.mock("../lib/rpc", () => ({ rpc: { creditsAdmin: api } }));
vi.mock("../lib/query", () => ({
  useSpaceQueries: () => ({
    creditsAdmin: {
      list: {
        key: () => ["credits"],
        queryOptions: () => ({
          queryKey: ["credits"],
          queryFn: async () => {
            if (state.pending) return new Promise(() => undefined);
            if (state.failing) throw new Error("down");
            return {
              truncated: state.truncated,
              organizations: [
                {
                  organizationId: "o1",
                  name: "Acme",
                  owner: { name: "Ana Lima", email: "ana@example.test" },
                  monthlyAllowance: state.allowance,
                  monthlyRemaining: 60,
                  topup: 20,
                  total: 80,
                },
              ],
            };
          },
        }),
      },
    },
  }),
}));

import { AdminCredits } from "./AdminCredits";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
const root = createRoot(host);
afterEach(() => {
  act(() => root.render(null));
  api.grant.mockReset();
  api.setAllowance.mockReset();
  state.allowance = 100;
  state.truncated = false;
  state.failing = false;
  state.pending = false;
});

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <AdminCredits />
      </QueryClientProvider>,
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function type(selector: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const submit = (form: Element) =>
  act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
const button = (label: string) =>
  [...host.querySelectorAll("button")].find((item) => item.textContent === label)!;
const addField = 'input[aria-label="Add credits to Acme"]';
const monthlyField = 'input[aria-label="Monthly credits for Acme"]';

it("lists each organization with labelled total and top-up", async () => {
  await show();
  expect(host.textContent).toContain("Acme");
  const labels = [...host.querySelectorAll("dt")].map((item) => item.textContent);
  expect(labels).toEqual(["Total", "Top-up"]);
  expect([...host.querySelectorAll("dd")].map((item) => item.textContent)).toEqual(["80", "20"]);
});

it("tells who to bill and how much of the month's credits were used", async () => {
  await show();
  expect(host.textContent).toContain("Ana Lima · ana@example.test");
  expect(host.textContent).toContain("40 of 100 used this month");
  const bar = host.querySelector('[role="progressbar"]')!;
  expect(bar.getAttribute("aria-valuenow")).toBe("40");
  expect(bar.getAttribute("aria-label")).toBe("Used this month by Acme");
});

it("shows the page loader while the list loads", async () => {
  state.pending = true;
  await show();
  expect(host.textContent).toContain("loading");
});

it("says so when the list could not be loaded instead of staying blank", async () => {
  state.failing = true;
  await show();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not load");
});

it("says when the list is cut short", async () => {
  state.truncated = true;
  await show();
  expect(host.textContent).toContain("Only the first organizations are shown.");
});

it("adds a top-up to the organization and clears the field", async () => {
  api.grant.mockResolvedValue({ ok: true });
  await show();
  await type(addField, "50");
  await submit(host.querySelectorAll("form")[0]!);
  expect(api.grant).toHaveBeenCalledWith({ organizationId: "o1", credits: 50 });
  expect(host.querySelector<HTMLInputElement>(addField)!.value).toBe("");
});

it("asks to confirm a large top-up, and only the second press gives it", async () => {
  api.grant.mockResolvedValue({ ok: true });
  await show();
  await type(addField, "5000");
  await submit(host.querySelectorAll("form")[0]!);
  expect(api.grant).not.toHaveBeenCalled();
  expect(button("Confirm 5000")).toBeDefined();
  await submit(host.querySelectorAll("form")[0]!);
  expect(api.grant).toHaveBeenCalledWith({ organizationId: "o1", credits: 5000 });
});

it("drops the confirmation when the amount is changed", async () => {
  await show();
  await type(addField, "5000");
  await submit(host.querySelectorAll("form")[0]!);
  await type(addField, "6000");
  expect(button("Add")).toBeDefined();
  await submit(host.querySelectorAll("form")[0]!);
  expect(api.grant).not.toHaveBeenCalled();
});

it("sets the organization's own monthly allowance with a button of its own name", async () => {
  api.setAllowance.mockResolvedValue({ ok: true });
  await show();
  await type(monthlyField, "300");
  expect(button("Set monthly")).toBeDefined();
  await submit(host.querySelectorAll("form")[1]!);
  expect(api.setAllowance).toHaveBeenCalledWith({ organizationId: "o1", monthlyAllowance: 300 });
});

it("goes back to the default allowance", async () => {
  api.setAllowance.mockResolvedValue({ ok: true });
  await show();
  await act(async () => button("Use default").click());
  expect(api.setAllowance).toHaveBeenCalledWith({ organizationId: "o1", monthlyAllowance: null });
});

it("shows the allowance the server now has after it is set", async () => {
  api.setAllowance.mockImplementation(async (input: { monthlyAllowance: number | null }) => {
    state.allowance = input.monthlyAllowance ?? 100;
    return { ok: true };
  });
  await show();
  await type(monthlyField, "300");
  await submit(host.querySelectorAll("form")[1]!);
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(host.querySelector<HTMLInputElement>(monthlyField)!.value).toBe("300");

  await act(async () => button("Use default").click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(host.querySelector<HTMLInputElement>(monthlyField)!.value).toBe("100");
});

it("refuses a top-up that is not a whole number above zero, without calling the server", async () => {
  await show();
  await type(addField, "0");
  await submit(host.querySelectorAll("form")[0]!);
  expect(api.grant).not.toHaveBeenCalled();
});

it("says so when saving fails", async () => {
  api.grant.mockRejectedValue(new Error("no"));
  await show();
  await type(addField, "5");
  await submit(host.querySelectorAll("form")[0]!);
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not save");
});
