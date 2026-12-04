// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const invite = vi.hoisted(() => vi.fn());
const members = vi.hoisted(() => ({ canManage: true }));
vi.mock("../lib/space-rpc", () => ({ useSpaceRpc: () => ({ spaces: { members: { invite } } }) }));
vi.mock("../lib/query", () => ({
  useSpaceQueries: () => ({
    spaces: {
      members: {
        list: {
          queryOptions: () => ({
            queryKey: ["members"],
            queryFn: async () => ({ members: [], invitations: [], canManage: members.canManage }),
          }),
        },
      },
    },
  }),
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    String.raw({ raw: parts }, ...values);
  return {
    useLingui: () => ({ t }),
    Trans: ({ children }: { children: ReactNode }) => children,
    Plural: ({ value, other }: { value: number; other: string }) =>
      other.replace("#", String(value)),
  };
});

import { InviteTeamDialog } from "./InviteTeamDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>;
let container: HTMLDivElement;

async function render() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <InviteTeamDialog open onOpenChange={() => undefined} />
      </QueryClientProvider>,
    );
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

function byTestId<T extends HTMLElement>(id: string) {
  const found = document.body.querySelector<T>(`[data-testid="${id}"]`);
  if (!found) throw new Error(`missing ${id}`);
  return found;
}

function type(value: string) {
  const box = byTestId<HTMLInputElement>("invite-email");
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(box, value);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  invite.mockReset();
  members.canManage = true;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

it("sends an invite in one step with the Editor default and confirms it", async () => {
  invite.mockResolvedValue({ email: "ana@acme.com.br", emailSent: true });
  await render();
  const send = byTestId<HTMLButtonElement>("invite-send");
  expect(send.disabled).toBe(true);
  type("ana@acme.com.br");
  expect(send.disabled).toBe(false);
  await act(async () => send.click());
  expect(invite).toHaveBeenCalledWith({ email: "ana@acme.com.br", role: "member" });
  expect(byTestId("invite-result").textContent).toContain("Invitation sent");
  expect(byTestId<HTMLInputElement>("invite-email").value).toBe("");
});

it("offers the link to copy when the e-mail did not go out", async () => {
  invite.mockResolvedValue({
    email: "joao@acme.com.br",
    emailSent: false,
    inviteUrl: "https://x.test/i/1",
  });
  await render();
  type("joao@acme.com.br");
  await act(async () => byTestId<HTMLButtonElement>("invite-send").click());
  const result = byTestId("invite-result").textContent ?? "";
  expect(result).toContain("Invitation link ready");
  expect(result).toContain("Copy link");
});

it("flags an invalid address when leaving the field", async () => {
  await render();
  type("ana@acme");
  act(() => {
    byTestId<HTMLInputElement>("invite-email").dispatchEvent(
      new FocusEvent("focusout", { bubbles: true }),
    );
  });
  expect(document.body.textContent).toContain("Enter a valid email address.");
  expect(byTestId<HTMLButtonElement>("invite-send").disabled).toBe(true);
});

it("tells people who cannot invite whom to ask", async () => {
  members.canManage = false;
  await render();
  expect(document.body.textContent).toContain(
    "Ask an owner or admin if you need to invite someone.",
  );
  expect(document.body.querySelector('[data-testid="invite-send"]')).toBeNull();
});
