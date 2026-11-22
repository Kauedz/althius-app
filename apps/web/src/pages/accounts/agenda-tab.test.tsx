// @vitest-environment jsdom

import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  bookings: {
    calendars: {
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    list: vi.fn(),
    updateStatus: vi.fn(),
  },
}));

vi.mock("../../lib/features", () => ({
  AGENDA_ENABLED: true,
  INBOX_ENABLED: false,
}));

vi.mock("../../lib/rpc", () => ({
  rpc: api,
}));

vi.mock("../../lib/accounts/use-ownership", () => ({
  useWorkspaceOwnership: () => ({
    me: { userId: "u-1", name: "Ana", isSpaceOwner: true },
    members: [
      { userId: "u-1", name: "Ana", email: "ana@example.com", role: "owner" },
      { userId: "u-2", name: "Bruno", email: "bruno@example.com", role: "member" },
    ],
  }),
}));

vi.mock("../../lib/copy-text", () => ({
  useCopyText: () => [false, vi.fn()],
}));

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return {
    useLingui: () => ({ t, i18n: { locale: "pt-BR" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});

vi.mock("@althius/ui-web", () => ({
  Badge: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  Button: ({
    variant: _v,
    size: _s,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props} />
  ),
  cn: (...xs: unknown[]) => xs.filter(Boolean).join(" "),
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
  DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  Field: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  FieldLabel: ({ children, htmlFor, ...props }: ComponentProps<"label">) => (
    <label htmlFor={htmlFor} {...props}>
      {children}
    </label>
  ),
  Input: (props: ComponentProps<"input">) => <input {...props} />,
  NativeSelect: (props: ComponentProps<"select">) => <select {...props} />,
  NativeSelectOption: (props: ComponentProps<"option">) => <option {...props} />,
  Switch: ({
    id,
    checked,
    onCheckedChange,
  }: {
    id?: string;
    checked: boolean;
    onCheckedChange: (v: boolean) => void;
  }) => (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
    />
  ),
  Textarea: (props: ComponentProps<"textarea">) => <textarea {...props} />,
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { AgendaTab } from "./agenda-tab";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  const today = new Date();
  today.setHours(14, 0, 0, 0);

  api.bookings.calendars.list.mockResolvedValue([
    {
      id: "cal-1",
      spaceId: "sp-1",
      name: "Demo 30 min",
      description: null,
      slug: "demo-1234567890",
      active: true,
      durationMinutes: 30,
      bufferMinutes: 10,
      timezone: "America/Sao_Paulo",
      minNoticeMinutes: 120,
      maxAdvanceDays: 30,
      availableDays: [1, 2, 3, 4, 5],
      windowStart: "09:00",
      windowEnd: "18:00",
      skipBrazilHolidays: true,
      meetingUrl: "https://meet.google.com/abc",
      hostUserIds: ["u-1", "u-2"],
      hosts: [
        { userId: "u-1", name: "Ana" },
        { userId: "u-2", name: "Bruno" },
      ],
      roundRobinCursor: 0,
      sendEmailReminders: true,
      sendWhatsappReminders: false,
      publicPath: "/agendar/demo-1234567890",
      createdAt: today.toISOString(),
      updatedAt: today.toISOString(),
    },
  ]);

  api.bookings.list.mockResolvedValue([
    {
      id: "bk-1",
      spaceId: "sp-1",
      calendarId: "cal-1",
      calendarName: "Demo 30 min",
      calendarSlug: "demo-1234567890",
      hostUserId: "u-1",
      hostName: "Ana",
      accountId: "acc-1",
      accountName: "Acme Brasil",
      contactId: "ct-1",
      contactName: "Carlos",
      interactionId: "int-1",
      guestName: "Carlos",
      guestEmail: "carlos@acme.com.br",
      guestCompany: "Acme Brasil",
      guestPhone: null,
      notes: null,
      startsAt: today.toISOString(),
      endsAt: new Date(today.getTime() + 30 * 60_000).toISOString(),
      timezone: "America/Sao_Paulo",
      meetingUrl: "https://meet.google.com/abc",
      status: "scheduled",
      cancelReason: null,
      confirmationSentAt: null,
      reminder24hSentAt: null,
      reminder1hSentAt: null,
      noShowDetectedAt: null,
      cancelledAt: null,
      completedAt: null,
      createdAt: today.toISOString(),
    },
  ]);

  api.bookings.updateStatus.mockResolvedValue({});
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("AgendaTab", () => {
  it("renders round-robin calendar card and weekly bookings, and marks no-show", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <AgendaTab />
        </MemoryRouter>,
      );
    });
    await flush();

    expect(container.querySelector('[data-testid="calendar-card-demo-1234567890"]')).not.toBeNull();
    expect(container.textContent).toContain("Round-robin");
    expect(container.textContent).toContain("Acme Brasil");
    expect(container.textContent).toContain("Carlos");
    expect(container.textContent).not.toMatch(/\bcrm\b/i);

    const noShowBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("No-show"),
    );
    expect(noShowBtn).toBeDefined();
    await act(async () => {
      noShowBtn!.click();
    });
    await flush();

    expect(api.bookings.updateStatus).toHaveBeenCalledWith({ id: "bk-1", status: "no_show" });
  });
});
