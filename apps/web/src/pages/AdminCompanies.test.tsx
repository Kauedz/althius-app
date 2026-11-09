// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ create: vi.fn() }));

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

vi.mock("../lib/rpc", () => ({ rpc: { companiesAdmin: api } }));

import { AdminCompanies } from "./AdminCompanies";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
const root = createRoot(host);
afterEach(() => {
  act(() => root.render(null));
  api.create.mockReset();
});

async function show() {
  await act(async () => root.render(<AdminCompanies />));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const submit = () =>
  act(async () => {
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

it("submits company creation with name, email and seats", async () => {
  api.create.mockResolvedValueOnce({
    organizationId: "org-1",
    spaceId: "space-1",
    invitationId: "inv-1",
  });
  await show();

  const inputs = host.querySelectorAll<HTMLInputElement>("input");
  expect(inputs).toHaveLength(3);

  await type(inputs[0]!, "Acme Corp");
  await type(inputs[1]!, "lead@acme.test");
  await type(inputs[2]!, "10");

  await submit();

  expect(api.create).toHaveBeenCalledWith({
    name: "Acme Corp",
    email: "lead@acme.test",
    seats: 10,
  });
});

it("shows invite link when returned from creation without email delivery", async () => {
  api.create.mockResolvedValueOnce({
    organizationId: "org-1",
    spaceId: "space-1",
    invitationId: "inv-1",
    inviteUrl: "https://althius.test/invite/inv-1",
  });
  await show();

  const inputs = host.querySelectorAll<HTMLInputElement>("input");
  await type(inputs[0]!, "Acme Corp");
  await type(inputs[1]!, "lead@acme.test");

  await submit();

  const inviteLink = host.querySelector('[data-testid="company-invite-link"]');
  expect(inviteLink).not.toBeNull();
  expect(inviteLink?.querySelector("input")?.value).toBe("https://althius.test/invite/inv-1");
});
