// @vitest-environment jsdom

import type { SpaceMembersView } from "@althius/contracts";
import { SpaceMembersViewSchema } from "@althius/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type React from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRpc = vi.hoisted(() => ({
  spaces: {
    members: {
      invite: vi.fn(),
      cancelInvitation: vi.fn(),
      setRole: vi.fn(),
      remove: vi.fn(),
    },
  },
}));

let mockListData: SpaceMembersView | Promise<SpaceMembersView>;

vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock("@althius/ui-web", () => ({
  Button: ({ children, ...props }: React.ComponentProps<"button">) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  Input: (props: React.ComponentProps<"input">) => <input {...props} />,
  NativeSelect: ({ children, onChange, value, ...props }: React.ComponentProps<"select">) => (
    <select value={value} onChange={onChange} {...props}>
      {children}
    </select>
  ),
  NativeSelectOption: ({ children, value, ...props }: React.ComponentProps<"option">) => (
    <option value={value} {...props}>
      {children}
    </option>
  ),
  OptionSelect: ({
    value,
    options,
    onValueChange,
    disabled,
    id,
    "aria-label": ariaLabel,
  }: {
    value: string | null;
    options: { value: string; label: string }[];
    onValueChange: (value: string) => void;
    disabled?: boolean;
    id?: string;
    "aria-label"?: string;
  }) => (
    <select
      id={id}
      aria-label={ariaLabel}
      value={value ?? ""}
      disabled={disabled}
      onChange={(event) => onValueChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
  Skeleton: (props: React.ComponentProps<"div">) => <div data-testid="skeleton" {...props} />,
  Spinner: (props: React.ComponentProps<"span">) => <span data-testid="spinner" {...props} />,
}));

vi.mock("../lib/space-rpc", () => ({
  useSpaceRpc: () => mockRpc,
}));

vi.mock("../lib/query", () => ({
  useSpaceQueries: () => ({
    spaces: {
      members: {
        list: {
          queryOptions: () => ({
            queryKey: ["spaces", "members", "list"],
            queryFn: async () => mockListData,
          }),
        },
      },
    },
  }),
}));

import { canRemove, SpaceMembersSection } from "./SpaceMembersSection";

describe("space members view contract", () => {
  it("describes an empty roster and a manager roster", () => {
    expect(
      SpaceMembersViewSchema.parse({
        members: [],
        invitations: [],
        seats: { used: 0, limit: null },
        canManage: false,
        yourRole: "member",
      }).members,
    ).toEqual([]);

    const populated = SpaceMembersViewSchema.parse({
      members: [
        {
          userId: "user_1",
          email: "kaue@althius.app",
          name: "Kauê",
          role: "owner",
          joinedAt: "2026-11-05T15:00:00.000Z",
          isYou: true,
        },
        {
          userId: "user_2",
          email: "sdr@empresa.com.br",
          name: "Ana Souza",
          role: "member",
          joinedAt: "2026-11-05T16:00:00.000Z",
          isYou: false,
        },
      ],
      invitations: [
        {
          id: "inv_1",
          email: "ae@empresa.com.br",
          role: "admin",
          status: "pending",
          expiresAt: "2026-11-12T15:00:00.000Z",
          createdAt: "2026-11-05T15:30:00.000Z",
          inviterName: "Kauê",
        },
      ],
      seats: { used: 3, limit: 5 },
      canManage: true,
      yourRole: "owner",
    });
    expect(populated.seats.used).toBe(3);
    expect(populated.invitations[0]?.email).toBe("ae@empresa.com.br");
  });
});

describe("SpaceMembersSection", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;
  const writeTextMock = vi.fn().mockResolvedValue(undefined);

  async function flush() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.clearAllMocks();
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextMock,
      },
    });
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    queryClient.clear();
    container.remove();
    vi.unstubAllGlobals();
  });

  async function renderComponent() {
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <SpaceMembersSection />
        </QueryClientProvider>,
      );
    });
    await flush();
  }

  async function setInputValue(element: HTMLInputElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        element,
        value,
      );
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();
  }

  it("shows copyable link and input for pending invitations when canManage is true and inviteUrl exists", async () => {
    mockListData = {
      members: [
        {
          userId: "user_1",
          email: "ana.souza@exemplo.com.br",
          name: "Ana Souza",
          role: "owner",
          joinedAt: "2026-11-05T15:00:00.000Z",
          isYou: true,
        },
      ],
      invitations: [
        {
          id: "inv_1",
          email: "ana.souza@exemplo.com.br",
          role: "member",
          status: "pending",
          expiresAt: "2026-11-12T15:00:00.000Z",
          createdAt: "2026-11-05T15:30:00.000Z",
          inviterName: "Kauê",
          inviteUrl: "https://app.exemplo.com/invite/inv_1",
        },
      ],
      seats: { used: 2, limit: 5 },
      canManage: true,
      yourRole: "owner",
    };

    await renderComponent();

    const linkWrapper = container.querySelector(
      '[data-testid="space-invite-link-inv_1"]',
    ) as HTMLElement | null;
    expect(linkWrapper).not.toBeNull();
    const input = linkWrapper?.querySelector("input");
    expect(input?.value).toBe("https://app.exemplo.com/invite/inv_1");
    expect(linkWrapper?.textContent).toContain("Copy");
  });

  it("calls clipboard write with exact URL from API when copy button is clicked", async () => {
    const inviteUrl = "https://app.exemplo.com/invite/inv_1?token=special";
    mockListData = {
      members: [],
      invitations: [
        {
          id: "inv_1",
          email: "ana.souza@exemplo.com.br",
          role: "member",
          status: "pending",
          expiresAt: "2026-11-12T15:00:00.000Z",
          createdAt: "2026-11-05T15:30:00.000Z",
          inviterName: "Kauê",
          inviteUrl,
        },
      ],
      seats: { used: 1, limit: 5 },
      canManage: true,
      yourRole: "owner",
    };

    await renderComponent();

    const linkWrapper = container.querySelector('[data-testid="space-invite-link-inv_1"]');
    const copyButton = linkWrapper?.querySelector("button");
    expect(copyButton).not.toBeNull();

    await act(async () => {
      copyButton?.click();
    });
    await flush();

    expect(writeTextMock).toHaveBeenCalledWith(inviteUrl);
  });

  it("renders pending invitation without invite link when inviteUrl is missing", async () => {
    mockListData = {
      members: [],
      invitations: [
        {
          id: "inv_1",
          email: "ana.souza@exemplo.com.br",
          role: "member",
          status: "pending",
          expiresAt: "2026-11-12T15:00:00.000Z",
          createdAt: "2026-11-05T15:30:00.000Z",
          inviterName: "Kauê",
        },
      ],
      seats: { used: 1, limit: 5 },
      canManage: true,
      yourRole: "owner",
    };

    await renderComponent();

    expect(container.textContent).toContain("ana.souza@exemplo.com.br");
    expect(container.textContent).toContain("Cancel");
    expect(container.querySelector('[data-testid="space-invite-link-inv_1"]')).toBeNull();
  });

  it("lets the Dono pick Dono, Editor or Leitor for a member, and Editor or Leitor at the invitation", async () => {
    mockListData = {
      members: [
        {
          userId: "u_you",
          name: "Dono",
          email: "dono@exemplo.com.br",
          role: "owner",
          joinedAt: "2026-11-05T15:00:00.000Z",
          isYou: true,
        },
        {
          userId: "u_other",
          name: "Ana",
          email: "ana@exemplo.com.br",
          role: "member",
          joinedAt: "2026-11-06T15:00:00.000Z",
          isYou: false,
        },
      ],
      invitations: [],
      seats: { used: 2, limit: 5 },
      canManage: true,
      yourRole: "owner",
    };

    await renderComponent();

    const row = container.querySelector('[data-testid="space-member-u_other"]');
    const select = row?.querySelector("select");
    expect(select?.value).toBe("member");
    expect([...(select?.options ?? [])].map((option) => option.textContent)).toEqual([
      "Dono",
      "Editor",
      "Leitor",
    ]);
    expect(row?.textContent).toContain("Monthly credit limit");
    expect(row?.textContent).toContain("Remove");
    const inviteForm = container.querySelector('[data-testid="space-members-invite"]');
    const inviteSelect = inviteForm?.querySelector("select");
    expect([...(inviteSelect?.options ?? [])].map((option) => option.textContent)).toEqual([
      "Editor",
      "Leitor",
    ]);
  });

  it("invites as Editor by default and as Leitor when picked, saying what each can do", async () => {
    mockListData = {
      members: [
        {
          userId: "u_you",
          name: "Dono",
          email: "dono@exemplo.com.br",
          role: "owner",
          joinedAt: "2026-11-05T15:00:00.000Z",
          isYou: true,
        },
      ],
      invitations: [],
      seats: { used: 1, limit: 5 },
      canManage: true,
      yourRole: "owner",
    };
    mockRpc.spaces.members.invite.mockResolvedValue({ id: "inv_1", emailSent: true });
    await renderComponent();
    const inviteForm = container.querySelector('[data-testid="space-members-invite"]')!;
    const about = () => inviteForm.querySelector('[data-testid="invite-role-about"]')?.textContent;
    expect(about()).toContain("Edits ICP, memory and accounts");
    const emailInput = inviteForm.querySelector('input[type="email"]') as HTMLInputElement;
    await setInputValue(emailInput, "novo@exemplo.com.br");
    const send = () =>
      [...inviteForm.querySelectorAll("button")].find((b) => b.textContent === "Send invite")!;
    await act(async () => send().click());
    expect(mockRpc.spaces.members.invite).toHaveBeenLastCalledWith({
      email: "novo@exemplo.com.br",
      role: "member",
    });

    const select = inviteForm.querySelector("select") as HTMLSelectElement;
    await act(async () => {
      select.value = "viewer";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(about()).toContain("without editing");
    await setInputValue(emailInput, "leitor@exemplo.com.br");
    await act(async () => send().click());
    expect(mockRpc.spaces.members.invite).toHaveBeenLastCalledWith({
      email: "leitor@exemplo.com.br",
      role: "viewer",
    });
  });

  it("does not offer Remove on the owner to an admin, since only an owner can remove an owner", async () => {
    mockListData = {
      members: [
        {
          userId: "u_owner",
          name: "Dono",
          email: "dono@exemplo.com.br",
          role: "owner",
          joinedAt: "2026-11-05T15:00:00.000Z",
          isYou: false,
        },
        {
          userId: "u_admin",
          name: "Admin",
          email: "admin@exemplo.com.br",
          role: "admin",
          joinedAt: "2026-11-06T15:00:00.000Z",
          isYou: true,
        },
        {
          userId: "u_member",
          name: "Ana",
          email: "ana@exemplo.com.br",
          role: "member",
          joinedAt: "2026-11-07T15:00:00.000Z",
          isYou: false,
        },
      ],
      invitations: [],
      seats: { used: 3, limit: 5 },
      canManage: true,
      yourRole: "admin",
    };

    await renderComponent();

    const ownerRow = container.querySelector('[data-testid="space-member-u_owner"]');
    expect(ownerRow?.textContent).toContain("Dono");
    expect(ownerRow?.textContent).not.toContain("Remove");
    const memberRow = container.querySelector('[data-testid="space-member-u_member"]');
    expect(memberRow?.textContent).toContain("Remove");
  });

  it("decides who can be removed by role", () => {
    expect(canRemove("owner", "owner")).toBe(true);
    expect(canRemove("owner", "admin")).toBe(true);
    expect(canRemove("admin", "owner")).toBe(false);
    expect(canRemove("admin", "member")).toBe(true);
  });

  it("shows newly invited member in pending list after invite() and refresh; has no standalone space-invite-link below form", async () => {
    const initialData: SpaceMembersView = {
      members: [
        {
          userId: "user_1",
          email: "ana.souza@exemplo.com.br",
          name: "Ana Souza",
          role: "owner",
          joinedAt: "2026-11-05T15:00:00.000Z",
          isYou: true,
        },
      ],
      invitations: [],
      seats: { used: 1, limit: 5 },
      canManage: true,
      yourRole: "owner",
    };

    const refreshedData: SpaceMembersView = {
      ...initialData,
      seats: { used: 2, limit: 5 },
      invitations: [
        {
          id: "inv_new",
          email: "ana.souza@exemplo.com.br",
          role: "member",
          status: "pending",
          expiresAt: "2026-11-12T15:00:00.000Z",
          createdAt: "2026-11-05T15:30:00.000Z",
          inviterName: "Kauê",
          inviteUrl: "https://app.exemplo.com/invite/inv_new",
        },
      ],
    };

    mockListData = initialData;
    mockRpc.spaces.members.invite.mockImplementation(async () => {
      mockListData = refreshedData;
      return { id: "inv_new", inviteUrl: "https://app.exemplo.com/invite/inv_new" };
    });

    await renderComponent();

    // Verify initial state: no invitations
    expect(container.querySelector('[data-testid="space-invitations"]')).toBeNull();

    // Fill email input and submit
    const emailInput = container.querySelector('input[type="email"]') as HTMLInputElement;
    expect(emailInput).not.toBeNull();
    await setInputValue(emailInput, "ana.souza@exemplo.com.br");

    const inviteForm = container.querySelector('[data-testid="space-members-invite"]');
    const sendButton = inviteForm?.querySelector("button");
    expect(sendButton?.textContent).toContain("Send invite");

    await act(async () => {
      sendButton?.click();
    });
    await flush();

    expect(mockRpc.spaces.members.invite).toHaveBeenCalledWith({
      email: "ana.souza@exemplo.com.br",
      role: "member",
    });

    // Pending invitation link is in the list
    expect(container.querySelector('[data-testid="space-invite-link-inv_new"]')).not.toBeNull();

    // Verify NO standalone data-testid="space-invite-link" exists
    expect(container.querySelector('[data-testid="space-invite-link"]')).toBeNull();
  });

  it("says the e-mail did not go out only when the invitation answers so", async () => {
    mockListData = {
      members: [],
      invitations: [],
      seats: { used: 1, limit: 5 },
      canManage: true,
      yourRole: "owner",
    };
    const sendInvite = async () => {
      await setInputValue(
        container.querySelector('input[type="email"]') as HTMLInputElement,
        "ana.souza@exemplo.com.br",
      );
      await act(async () => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="space-members-invite"] button')
          ?.click();
      });
      await flush();
    };

    mockRpc.spaces.members.invite.mockResolvedValueOnce({ id: "inv_1", emailSent: true });
    await renderComponent();
    await sendInvite();
    expect(container.textContent).not.toContain("The e-mail could not be sent");

    mockRpc.spaces.members.invite.mockResolvedValueOnce({ id: "inv_2", emailSent: false });
    await sendInvite();
    expect(container.textContent).toContain("The e-mail could not be sent");
  });

  it("handles loading skeleton, error alert on invite failure, and 'No members yet.'", async () => {
    // 1. Loading skeleton
    mockListData = new Promise<SpaceMembersView>(() => {});
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <SpaceMembersSection />
        </QueryClientProvider>,
      );
    });
    expect(container.querySelectorAll('[data-testid="skeleton"]').length).toBe(2);

    // 2. "No members yet." when empty
    mockListData = {
      members: [],
      invitations: [],
      seats: { used: 0, limit: 5 },
      canManage: true,
      yourRole: "owner",
    };
    queryClient.clear();
    await renderComponent();
    expect(container.textContent).toContain("No members yet.");

    // 3. Error alert when invite fails
    mockRpc.spaces.members.invite.mockRejectedValueOnce(new Error("Network exploded"));
    const emailInput = container.querySelector('input[type="email"]') as HTMLInputElement;
    await setInputValue(emailInput, "ana.souza@exemplo.com.br");

    const sendButton = container
      .querySelector('[data-testid="space-members-invite"]')
      ?.querySelector("button");
    await act(async () => {
      sendButton?.click();
    });
    await flush();

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("Network exploded");
  });

  it("disables the invite button for invalid email and email without domain dot, enabling only when valid", async () => {
    mockListData = {
      members: [],
      invitations: [],
      seats: { used: 0, limit: 5 },
      canManage: true,
      yourRole: "owner",
    };
    await renderComponent();

    const emailInput = container.querySelector('input[type="email"]') as HTMLInputElement;
    const sendButton = container
      .querySelector('[data-testid="space-members-invite"]')
      ?.querySelector<HTMLButtonElement>("button");

    expect(sendButton?.disabled).toBe(true);

    // Email without dot in domain (no TLD)
    await setInputValue(emailInput, "ana.souza@exemplo");
    expect(sendButton?.disabled).toBe(true);

    // Completely invalid email
    await setInputValue(emailInput, "not-an-email");
    expect(sendButton?.disabled).toBe(true);

    // Valid email with domain dot
    await setInputValue(emailInput, "ana.souza@exemplo.com.br");
    expect(sendButton?.disabled).toBe(false);
  });

  it("renders role labels through translation for members and pending invitations", async () => {
    mockListData = {
      members: [
        {
          userId: "user_1",
          email: "ana@exemplo.com.br",
          name: "Ana",
          role: "owner",
          joinedAt: "2026-11-05T15:00:00.000Z",
          isYou: false,
        },
      ],
      invitations: [
        {
          id: "inv_1",
          email: "convidado@exemplo.com.br",
          role: "admin",
          status: "pending",
          expiresAt: "2026-11-12T15:00:00.000Z",
          createdAt: "2026-11-05T15:30:00.000Z",
          inviterName: "Kauê",
        },
      ],
      seats: { used: 1, limit: 5 },
      canManage: false,
      yourRole: "member",
    };
    await renderComponent();

    // In read-only mode (canManage: false), the member role is displayed as text
    const memberRow = container.querySelector('[data-testid="space-member-user_1"]');
    expect(memberRow?.textContent).toContain("Dono");

    // In pending invitation, the invitation role is displayed
    const invitations = container.querySelector('[data-testid="space-invitations"]');
    expect(invitations?.textContent).toContain("Administrador · invited by Kauê");
  });
});
