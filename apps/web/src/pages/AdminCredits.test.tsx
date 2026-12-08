// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  grant: vi.fn(),
  setAllowance: vi.fn(),
  setCostCap: vi.fn(),
  createCode: vi.fn(),
}));
const state = vi.hoisted(() => ({
  allowance: 100,
  truncated: false,
  failing: false,
  pending: false,
  ownCap: false,
}));

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
    i18n: { locale: "en" },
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
  // biome-ignore lint/a11y/noLabelWithoutControl: the real Label is tied to its field by htmlFor.
  Label: (props: React.ComponentProps<"label">) => <label {...props} />,
  Meter: ({
    children,
    value,
    "aria-label": label,
  }: {
    children: ReactNode;
    value: number;
    "aria-label": string;
  }) => (
    <meter aria-label={label} value={value}>
      {children}
    </meter>
  ),
  MeterTrack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  MeterIndicator: () => <div />,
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
                  cost: {
                    kipflow: 12.5,
                    treg: 2.25,
                    apify: 0,
                    total: 14.75,
                    cap: state.ownCap ? 250 : 100,
                    ownCap: state.ownCap,
                  },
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
  api.setCostCap.mockReset();
  api.createCode.mockReset();
  state.ownCap = false;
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
  await submit(host.querySelectorAll("li form")[0]!);
  expect(api.grant).toHaveBeenCalledWith({ organizationId: "o1", credits: 50 });
  expect(host.querySelector<HTMLInputElement>(addField)!.value).toBe("");
});

it("asks to confirm a large top-up, and only the second press gives it", async () => {
  api.grant.mockResolvedValue({ ok: true });
  await show();
  await type(addField, "5000");
  await submit(host.querySelectorAll("li form")[0]!);
  expect(api.grant).not.toHaveBeenCalled();
  expect(button("Confirm 5000")).toBeDefined();
  await submit(host.querySelectorAll("li form")[0]!);
  expect(api.grant).toHaveBeenCalledWith({ organizationId: "o1", credits: 5000 });
});

it("drops the confirmation when the amount is changed", async () => {
  await show();
  await type(addField, "5000");
  await submit(host.querySelectorAll("li form")[0]!);
  await type(addField, "6000");
  expect(button("Add")).toBeDefined();
  await submit(host.querySelectorAll("li form")[0]!);
  expect(api.grant).not.toHaveBeenCalled();
});

it("sets the organization's own monthly allowance with a button of its own name", async () => {
  api.setAllowance.mockResolvedValue({ ok: true });
  await show();
  await type(monthlyField, "300");
  expect(button("Set monthly")).toBeDefined();
  await submit(host.querySelectorAll("li form")[1]!);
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
    state.allowance = input.monthlyAllowance ?? 300;
    return { ok: true };
  });
  await show();
  await type(monthlyField, "300");
  await submit(host.querySelectorAll("li form")[1]!);
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(host.querySelector<HTMLInputElement>(monthlyField)!.value).toBe("300");

  await act(async () => button("Use default").click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(host.querySelector<HTMLInputElement>(monthlyField)!.value).toBe("300");
});

it("refuses a top-up that is not a whole number above zero, without calling the server", async () => {
  await show();
  await type(addField, "0");
  await submit(host.querySelectorAll("li form")[0]!);
  expect(api.grant).not.toHaveBeenCalled();
});

it("says so when saving fails", async () => {
  api.grant.mockRejectedValue(new Error("no"));
  await show();
  await type(addField, "5");
  await submit(host.querySelectorAll("li form")[0]!);
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not save");
});

it("shows what the paid services cost this client this month, each by its own name, against its limit", async () => {
  await show();
  expect(host.textContent).toContain("R$14.75 of R$100.00 in data this month");
  expect(host.textContent).toContain("Kipflow R$12.50");
  expect(host.textContent).toContain("Treg.to R$2.25");
  expect(host.textContent).toContain("Apify R$0.00");
  expect(host.querySelector("meter")?.getAttribute("aria-label")).toBe(
    "Data cost this month for Acme",
  );
});

it("sets this client's own data limit in reais, and offers the default again only once it has its own", async () => {
  api.setCostCap.mockResolvedValue({ ok: true });
  await show();
  expect(
    [...host.querySelectorAll("button")].some(
      (item) =>
        item.textContent === "Use default" &&
        item.closest("form")?.querySelector('input[aria-label^="Data limit"]'),
    ),
  ).toBe(false);
  await type('input[aria-label="Data limit for Acme, in reais"]', "150.5");
  await submit(
    host.querySelector('input[aria-label="Data limit for Acme, in reais"]')!.closest("form")!,
  );
  expect(api.setCostCap).toHaveBeenCalledWith({ organizationId: "o1", capBrl: 150.5 });
});

it("goes back to the deployment's limit when the client has its own", async () => {
  state.ownCap = true;
  api.setCostCap.mockResolvedValue({ ok: true });
  await show();
  const field = host.querySelector('input[aria-label="Data limit for Acme, in reais"]')!;
  const useDefault = [...field.closest("form")!.querySelectorAll("button")].find(
    (item) => item.textContent === "Use default",
  )!;
  await act(async () => useDefault.click());
  expect(api.setCostCap).toHaveBeenCalledWith({ organizationId: "o1", capBrl: null });
});

it("makes a credit code and shows it once, grouped for reading aloud", async () => {
  api.createCode.mockResolvedValue({
    code: "ABCDEFGHJKLMNPQR",
    credits: 500,
    maxRedemptions: 1,
    expiresAt: null,
  });
  await show();
  const panel = host.querySelector('[data-testid="credit-code-admin"]')!;
  await type('[data-testid="credit-code-admin"] input[type="number"]', "500");
  await submit(panel.querySelector("form")!);
  expect(api.createCode).toHaveBeenCalledWith({
    credits: 500,
    maxRedemptions: 1,
    validDays: null,
    note: "",
  });
  expect(host.querySelector('[data-testid="credit-code-made"] code')?.textContent).toBe(
    "ABCD-EFGH-JKLM-NPQR",
  );
});
