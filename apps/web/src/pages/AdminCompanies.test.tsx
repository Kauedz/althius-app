// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  pendingInvitations: vi.fn(),
  resendInvitation: vi.fn(),
}));
const emailApi = vi.hoisted(() => ({ status: vi.fn(), sendTest: vi.fn() }));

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

vi.mock("../lib/rpc", () => ({ rpc: { companiesAdmin: api, emailAdmin: emailApi } }));

import { AdminCompanies } from "./AdminCompanies";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const host = document.createElement("div");
const root = createRoot(host);
afterEach(() => {
  act(() => root.render(null));
  api.create.mockReset();
  api.list.mockReset();
  api.update.mockReset();
  api.remove.mockReset();
  api.pendingInvitations.mockReset();
  api.resendInvitation.mockReset();
  emailApi.status.mockReset();
  emailApi.sendTest.mockReset();
});

async function show(companies: unknown[] = [], delivers = true) {
  api.list.mockResolvedValue(companies);
  emailApi.status.mockResolvedValue({
    provider: delivers ? "resend" : "none",
    delivers,
    from: delivers ? "Althius <hello@mail.example.test>" : null,
  });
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
    emailSent: true,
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
    emailSent: false,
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

const personal = {
  organizationId: "org-2",
  name: "Personal",
  kind: "personal" as const,
  ownerEmails: ["solo@example.test"],
  members: 1,
  pendingInvitations: 0,
  seats: null,
  createdAt: "2026-11-01T10:00:00.000Z",
};
const company = {
  organizationId: "org-1",
  name: "Acme",
  kind: "company" as const,
  ownerEmails: ["boss@acme.test"],
  members: 3,
  pendingInvitations: 2,
  seats: 5,
  createdAt: "2026-11-02T10:00:00.000Z",
};

it("lists companies and personal accounts, marking the ones that signed up alone", async () => {
  await show([company, personal]);
  const rows = [...host.querySelectorAll('[data-testid="company-row"]')].map(
    (row) => row.textContent,
  );
  expect(rows[0]).toContain("Acme");
  expect(rows[0]).toContain("boss@acme.test");
  expect(rows[0]).toContain("3 members");
  expect(rows[0]).toContain("5 seats");
  expect(rows[0]).not.toContain("Personal account");
  expect(rows[1]).toContain("Personal account");
  expect(rows[1]).toContain("1 member");
  expect(rows[1]).toContain("No seat limit");
});

it("turns a personal account into a company by renaming it and giving it seats", async () => {
  api.update.mockResolvedValueOnce({ ok: true });
  await show([personal]);
  const edit = [...host.querySelectorAll("button")].find(
    (button) => button.textContent === "Edit",
  )!;
  await act(async () => edit.click());
  const [name, seats] = host.querySelectorAll<HTMLInputElement>(
    '[data-testid="company-row"] input',
  );
  await type(name!, "Beta Ltda");
  await type(seats!, "8");
  await act(async () => {
    host
      .querySelector('[data-testid="company-row"] form')!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(api.update).toHaveBeenCalledWith({ organizationId: "org-2", name: "Beta Ltda", seats: 8 });
});

const testWorkspace = {
  organizationId: "org-1",
  name: "Acme Teste",
  kind: "company",
  ownerEmails: ["a@acme.test"],
  members: 1,
  pendingInvitations: 0,
  seats: 5,
  createdAt: "2026-11-01T00:00:00.000Z",
};
const rowButton = (label: string, index = 0) =>
  [...host.querySelectorAll("button")].filter((item) => item.textContent === label)[index] as
    | HTMLButtonElement
    | undefined;

it("asks to type the company name before it can delete a workspace, and deletes only then", async () => {
  api.remove.mockResolvedValue({ ok: true, deletedAccounts: 1 });
  await show([testWorkspace]);
  expect(api.remove).not.toHaveBeenCalled();

  await act(async () => rowButton("Delete")!.click());
  const confirm = () => rowButton("Delete", 1)!;
  expect(confirm().disabled).toBe(true);

  const field = host.querySelector<HTMLInputElement>(
    'input[aria-label="Type the company name to confirm"]',
  )!;
  await type(field, "Outra empresa");
  expect(confirm().disabled).toBe(true);

  await type(field, "acme teste");
  expect(confirm().disabled).toBe(false);
  await act(async () => {
    confirm().click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(api.remove).toHaveBeenCalledWith({ organizationId: "org-1", name: "acme teste" });
  expect(api.list).toHaveBeenCalledTimes(2);
});

it("keeps the workspace and says why when it cannot be deleted", async () => {
  api.remove.mockRejectedValue(new Error("These accounts also belong to another workspace"));
  await show([testWorkspace]);
  await act(async () => rowButton("Delete")!.click());
  const field = host.querySelector<HTMLInputElement>(
    'input[aria-label="Type the company name to confirm"]',
  )!;
  await type(field, "Acme Teste");
  await act(async () => {
    rowButton("Delete", 1)!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  expect(host.textContent).toContain("Acme Teste");
});

it("closes the delete panel without deleting when cancelled", async () => {
  await show([testWorkspace]);
  await act(async () => rowButton("Delete")!.click());
  await act(async () => rowButton("Cancel")!.click());
  expect(host.querySelector('input[aria-label="Type the company name to confirm"]')).toBeNull();
  expect(api.remove).not.toHaveBeenCalled();
});

it("tells the operator the invitation went out by e-mail, without showing a link", async () => {
  api.create.mockResolvedValueOnce({
    organizationId: "org-1",
    spaceId: "space-1",
    invitationId: "inv-1",
    emailSent: true,
  });
  await show();
  const inputs = host.querySelectorAll<HTMLInputElement>("input");
  await type(inputs[0]!, "Acme Corp");
  await type(inputs[1]!, "lead@acme.test");
  await submit();
  expect(host.querySelector('[data-testid="company-invite-sent"]')?.textContent).toContain(
    "lead@acme.test",
  );
  expect(host.querySelector('[data-testid="company-invite-link"]')).toBeNull();
});

it("shows how e-mail is sent and sends the operator a test", async () => {
  emailApi.sendTest.mockResolvedValueOnce({ emailSent: true, to: "op@example.test" });
  await show();
  const status = host.querySelector('[data-testid="email-status"]')!;
  expect(status.textContent).toContain("Resend");
  expect(status.textContent).toContain("hello@mail.example.test");
  await act(async () => {
    rowButton("Send test e-mail")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(emailApi.sendTest).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[data-testid="email-status"]')?.textContent).toContain(
    "Test sent to op@example.test",
  );
});

it("says invitations are not sent by e-mail, and offers no test, when no provider delivers", async () => {
  await show([], false);
  const status = host.querySelector('[data-testid="email-status"]')!;
  expect(status.textContent).toContain("Invitations are not sent by e-mail");
  expect(rowButton("Send test e-mail")).toBeUndefined();
});

it("resends a pending invitation, and shows the link when the e-mail still cannot go out", async () => {
  api.pendingInvitations.mockResolvedValue([
    { id: "inv-9", email: "late@acme.test", role: "member", expiresAt: "2026-12-01T00:00:00.000Z" },
  ]);
  api.resendInvitation.mockResolvedValueOnce({
    emailSent: false,
    inviteUrl: "https://althius.test/invite/inv-9",
  });
  await show([company]);
  await act(async () => rowButton("Invitations")!.click());
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(host.querySelector('[data-testid="pending-invitations"]')?.textContent).toContain(
    "late@acme.test",
  );
  await act(async () => {
    rowButton("Resend")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(api.resendInvitation).toHaveBeenCalledWith({ invitationId: "inv-9" });
  expect(
    host.querySelector<HTMLInputElement>('[data-testid="resend-invite-link"] input')?.value,
  ).toBe("https://althius.test/invite/inv-9");
});
