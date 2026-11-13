// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  add: vi.fn(),
  remove: vi.fn(),
  approve: vi.fn(),
  dismiss: vi.fn(),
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
vi.mock("../lib/rpc", () => ({ rpc: { signupAccess: api } }));
vi.mock("../lib/query", () => ({
  useSpaceQueries: () => ({
    signupAccess: {
      list: {
        key: () => ["access"],
        queryOptions: () => ({
          queryKey: ["access"],
          queryFn: async () => ({ entries: ["@acme.test", "ana@beta.test"] }),
        }),
      },
      waitlist: {
        key: () => ["waitlist"],
        queryOptions: () => ({
          queryKey: ["waitlist"],
          queryFn: async () => ({
            entries: [
              { email: "pedro@wait.test", attempts: 2, lastAttemptAt: "2026-11-13T10:00:00Z" },
            ],
          }),
        }),
      },
    },
  }),
}));

import { AdminAccess } from "./AdminAccess";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
const root = createRoot(host);
afterEach(() => {
  act(() => root.render(null));
  api.add.mockReset();
  api.remove.mockReset();
  api.approve.mockReset();
  api.dismiss.mockReset();
});

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <AdminAccess />
      </QueryClientProvider>,
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function type(value: string) {
  const input = host.querySelector<HTMLInputElement>("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const submit = () =>
  act(async () =>
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );

it("lists who may sign up", async () => {
  await show();
  expect(host.textContent).toContain("@acme.test");
  expect(host.textContent).toContain("ana@beta.test");
});

it("adds an entry as typed, trimmed, and clears the field", async () => {
  api.add.mockResolvedValue({ ok: true });
  await show();
  await type("  @client.test ");
  await submit();
  expect(api.add).toHaveBeenCalledWith({ entry: "@client.test" });
  expect(host.querySelector("input")!.value).toBe("");
});

it("removes an entry", async () => {
  api.remove.mockResolvedValue({ ok: true });
  await show();
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Remove @acme.test"]')!.click(),
  );
  expect(api.remove).toHaveBeenCalledWith({ entry: "@acme.test" });
});

it("says so when an entry is refused", async () => {
  api.add.mockRejectedValue(new Error("no"));
  await show();
  await type("everyone");
  await submit();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not save");
});

it("lists who waits for approval, and approves one with a click", async () => {
  api.approve.mockResolvedValue({ ok: true });
  await show();
  expect(host.textContent).toContain("pedro@wait.test");
  const approve = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Approve pedro@wait.test"]',
  )!;
  await act(async () => approve.click());
  expect(api.approve).toHaveBeenCalledWith({ email: "pedro@wait.test" });
  expect(api.add).not.toHaveBeenCalled();
});

it("turns a waiting e-mail away without approving it", async () => {
  api.dismiss.mockResolvedValue({ ok: true });
  await show();
  const dismiss = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Dismiss pedro@wait.test"]',
  )!;
  await act(async () => dismiss.click());
  expect(api.dismiss).toHaveBeenCalledWith({ email: "pedro@wait.test" });
  expect(api.approve).not.toHaveBeenCalled();
});
