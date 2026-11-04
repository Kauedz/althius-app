// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ grant: vi.fn(), setAllowance: vi.fn() }));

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
vi.mock("../lib/rpc", () => ({ rpc: { creditsAdmin: api } }));
vi.mock("../lib/query", () => ({
  useSpaceQueries: () => ({
    creditsAdmin: {
      list: {
        key: () => ["credits"],
        queryOptions: () => ({
          queryKey: ["credits"],
          queryFn: async () => ({
            truncated: false,
            organizations: [
              {
                organizationId: "o1",
                name: "Acme",
                monthlyAllowance: 100,
                monthlyRemaining: 60,
                topup: 20,
                total: 80,
              },
            ],
          }),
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

it("lists each organization with its balance", async () => {
  await show();
  expect(host.textContent).toContain("Acme");
  expect(host.textContent).toContain("80");
});

it("adds a top-up to the organization and clears the field", async () => {
  api.grant.mockResolvedValue({ ok: true });
  await show();
  await type('input[aria-label="Add credits to Acme"]', "50");
  await submit(host.querySelectorAll("form")[0]!);
  expect(api.grant).toHaveBeenCalledWith({ organizationId: "o1", credits: 50 });
  expect(
    host.querySelector<HTMLInputElement>('input[aria-label="Add credits to Acme"]')!.value,
  ).toBe("");
});

it("sets the organization's own monthly allowance", async () => {
  api.setAllowance.mockResolvedValue({ ok: true });
  await show();
  await type('input[aria-label="Monthly credits for Acme"]', "300");
  await submit(host.querySelectorAll("form")[1]!);
  expect(api.setAllowance).toHaveBeenCalledWith({ organizationId: "o1", monthlyAllowance: 300 });
});

it("refuses a top-up that is not a whole number above zero, without calling the server", async () => {
  await show();
  await type('input[aria-label="Add credits to Acme"]', "0");
  await submit(host.querySelectorAll("form")[0]!);
  expect(api.grant).not.toHaveBeenCalled();
});

it("says so when saving fails", async () => {
  api.grant.mockRejectedValue(new Error("no"));
  await show();
  await type('input[aria-label="Add credits to Acme"]', "5");
  await submit(host.querySelectorAll("form")[0]!);
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not save");
});
