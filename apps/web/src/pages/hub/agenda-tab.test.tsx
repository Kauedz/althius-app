// @vitest-environment jsdom

import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toggleGroupHandler = vi.hoisted(() => ({
  current: null as ((next: string[]) => void) | null,
}));

const api = vi.hoisted(() => ({
  bookings: {
    calendars: {
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    list: vi.fn(),
    create: vi.fn(),
    updateStatus: vi.fn(),
    calendarEvents: vi.fn(),
  },
  accounts: {
    list: vi.fn(async () => []),
  },
  contacts: {
    list: vi.fn(async () => []),
  },
}));

vi.mock("../../lib/features", () => ({
  AGENDA_ENABLED: true,
  INBOX_ENABLED: true,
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
    type = "button",
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type={type} {...props} />
  ),
  cn: (...xs: unknown[]) => xs.filter(Boolean).join(" "),
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
  DialogContent: ({ children, ...props }: ComponentProps<"div"> & { children: ReactNode }) => (
    <div {...props}>{children}</div>
  ),
  DialogDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  Field: ({ children, className }: { children: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  FieldLabel: ({ children, htmlFor, ...props }: ComponentProps<"label">) => (
    <label htmlFor={htmlFor} {...props}>
      {children}
    </label>
  ),
  Input: (props: ComponentProps<"input">) => <input {...props} />,
  NativeSelect: (props: ComponentProps<"select">) => <select {...props} />,
  NativeSelectOption: (props: ComponentProps<"option">) => <option {...props} />,
  Spinner: (props: ComponentProps<"span">) => <span role="status" {...props} />,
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
  ToggleGroup: ({
    children,
    value,
    onValueChange,
    "aria-label": ariaLabel,
    className,
  }: {
    children: ReactNode;
    value: string[];
    onValueChange: (next: string[]) => void;
    "aria-label"?: string;
    className?: string;
  }) => {
    toggleGroupHandler.current = onValueChange;
    return (
      <fieldset aria-label={ariaLabel} data-value={value[0]} className={className}>
        {children}
      </fieldset>
    );
  },
  ToggleGroupItem: ({
    value,
    children,
    ...props
  }: ComponentProps<"button"> & { value: string }) => (
    <button
      type="button"
      data-toggle-value={value}
      onClick={() => toggleGroupHandler.current?.([value])}
      {...props}
    >
      {children}
    </button>
  ),
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { AgendaTab } from "./agenda-tab";

let container: HTMLDivElement;
let root: Root;
let currentSearch = "";

function LocationProbe() {
  currentSearch = useLocation().search;
  return null;
}

function makeBooking(overrides: Record<string, unknown> = {}) {
  const today = new Date();
  today.setHours(14, 0, 0, 0);
  return {
    id: "bk-1",
    spaceId: "sp-1",
    calendarId: "cal-1",
    calendarName: "Demo 30 min",
    calendarSlug: "demo-1234567890",
    title: "Demo comercial",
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
    notes: "Alinhar escopo",
    startsAt: today.toISOString(),
    endsAt: new Date(today.getTime() + 30 * 60_000).toISOString(),
    timezone: "America/Sao_Paulo",
    meetingUrl: "https://meet.google.com/abc-defg-hij",
    externalEventId: null,
    externalProvider: null,
    status: "scheduled",
    cancelReason: null,
    confirmationSentAt: null,
    reminder24hSentAt: null,
    reminder1hSentAt: null,
    noShowDetectedAt: null,
    cancelledAt: null,
    completedAt: null,
    createdAt: today.toISOString(),
    ...overrides,
  };
}

function setInputValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  currentSearch = "";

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
      meetingUrl: "https://meet.google.com/abc-defg-hij",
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

  api.bookings.list.mockResolvedValue([makeBooking()]);
  api.bookings.calendarEvents.mockResolvedValue({
    connectedCalendars: [],
    composioAvailable: true,
    events: [],
    syncedAt: today.toISOString(),
    warning: null,
  });
  api.bookings.updateStatus.mockResolvedValue({});
  api.bookings.create.mockReset();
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

async function renderAgenda(props: ComponentProps<typeof AgendaTab> = {}) {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/app/hub?tab=agenda"]}>
        <LocationProbe />
        <AgendaTab {...props} />
      </MemoryRouter>,
    );
  });
  await flush();
}

describe("Hub AgendaTab", () => {
  it("renders round-robin calendar card, booking link, detail dialog, and marks no-show", async () => {
    await renderAgenda();

    expect(container.querySelector('[data-testid="calendar-card-demo-1234567890"]')).not.toBeNull();
    expect(container.textContent).toContain("Round-robin");
    expect(container.textContent).toContain("Acme Brasil");
    expect(container.textContent).toContain("Carlos");
    expect(container.textContent).not.toMatch(/\bcrm\b/i);

    const joinLink = container.querySelector<HTMLAnchorElement>(
      '[data-testid="booking-join-bk-1"]',
    );
    expect(joinLink?.getAttribute("href")).toBe("https://meet.google.com/abc-defg-hij");

    // Clicking title opens meeting detail dialog with meeting link
    const titleTrigger = container.querySelector<HTMLButtonElement>(
      '[data-testid="booking-detail-trigger-bk-1"]',
    );
    await act(async () => titleTrigger?.click());
    expect(container.querySelector('[data-testid="meeting-detail-dialog"]')).not.toBeNull();
    expect(
      container.querySelector('[data-testid="meeting-detail-link-box"]')?.textContent,
    ).toContain("https://meet.google.com/abc-defg-hij");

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

  it("degrades gracefully when no external calendar is connected and links to Integrations overlay", async () => {
    await renderAgenda();

    const connectBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="agenda-connect-calendar"]',
    );
    expect(connectBtn).not.toBeNull();
    expect(connectBtn?.textContent).toContain("Connect Google Calendar / Outlook");

    await act(async () => connectBtn?.click());
    expect(currentSearch).toContain("integrations");
  });

  it("merges Google Calendar and Outlook events in Week and Day views, deduplicates synced meetings, and refreshes on demand", async () => {
    const today = new Date();
    today.setHours(15, 0, 0, 0);
    const syncedBooking = makeBooking({
      id: "bk-synced",
      externalProvider: "googlecalendar",
      externalEventId: "g-synced-1",
    });
    api.bookings.list.mockResolvedValue([syncedBooking]);
    api.bookings.calendarEvents.mockResolvedValue({
      connectedCalendars: [
        { connectionId: "conn-g", provider: "googlecalendar", displayName: "Google Agenda" },
        { connectionId: "conn-o", provider: "outlook", displayName: "Outlook" },
      ],
      composioAvailable: true,
      events: [
        // Duplicate of bk-synced — must be deduplicated
        {
          id: "g-synced-1",
          provider: "googlecalendar",
          title: "Demo comercial",
          startsAt: syncedBooking.startsAt,
          endsAt: syncedBooking.endsAt,
          allDay: false,
          meetingUrl: syncedBooking.meetingUrl,
          htmlLink: null,
          location: null,
          attendees: [],
        },
        // External-only Outlook event
        {
          id: "o-ext-1",
          provider: "outlook",
          title: "Board sync",
          startsAt: today.toISOString(),
          endsAt: new Date(today.getTime() + 45 * 60_000).toISOString(),
          allDay: false,
          meetingUrl: "https://teams.microsoft.com/l/meetup-join/board",
          htmlLink: null,
          location: "Microsoft Teams",
          attendees: ["cfo@acme.com"],
        },
      ],
      syncedAt: today.toISOString(),
      warning: null,
    });

    await renderAgenda();

    // Synced duplicate is omitted; external-only Outlook event is displayed with distinction
    expect(container.querySelector('[data-testid="external-event-row-g-synced-1"]')).toBeNull();
    const extRow = container.querySelector('[data-testid="external-event-row-o-ext-1"]');
    expect(extRow).not.toBeNull();
    expect(extRow?.getAttribute("data-source")).toBe("external");
    expect(extRow?.getAttribute("data-provider")).toBe("outlook");
    expect(extRow?.textContent).toContain("Board sync");
    expect(extRow?.textContent).toContain("Outlook");

    // Switch to Day view
    const dayBtn = container.querySelector<HTMLButtonElement>('[data-testid="agenda-view-day"]');
    await act(async () => dayBtn?.click());
    await flush();
    expect(container.textContent).toContain("Day schedule");
    expect(container.querySelector('[data-testid="external-event-row-o-ext-1"]')).not.toBeNull();

    // Click Refresh triggers forceRefresh: true
    const refreshBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="agenda-refresh-external"]',
    );
    await act(async () => refreshBtn?.click());
    await flush();
    expect(api.bookings.calendarEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({ forceRefresh: true }),
    );
  });

  it("regression: creating a meeting immediately appears in Agenda with its link even when scheduled in a future week", async () => {
    const nextWeekDate = new Date();
    nextWeekDate.setDate(nextWeekDate.getDate() + 9);
    const yyyy = nextWeekDate.getFullYear();
    const mm = String(nextWeekDate.getMonth() + 1).padStart(2, "0");
    const dd = String(nextWeekDate.getDate()).padStart(2, "0");
    const dateKey = `${yyyy}-${mm}-${dd}`;
    const createdStartsAt = new Date(
      yyyy,
      nextWeekDate.getMonth(),
      nextWeekDate.getDate(),
      11,
      0,
    ).toISOString();
    const createdEndsAt = new Date(
      yyyy,
      nextWeekDate.getMonth(),
      nextWeekDate.getDate(),
      11,
      30,
    ).toISOString();

    const createdBooking = makeBooking({
      id: "bk-created-9",
      title: "Kickoff Enterprise",
      guestName: "Renan",
      guestEmail: "renan@acme.com.br",
      guestCompany: "Acme Enterprise",
      startsAt: createdStartsAt,
      endsAt: createdEndsAt,
      meetingUrl: "https://meet.google.com/new-link-xyz",
    });

    // Initially empty current week; once created, list returns createdBooking for that window
    let created = false;
    api.bookings.list.mockImplementation(async () => (created ? [createdBooking] : []));
    api.bookings.create.mockImplementation(async () => {
      created = true;
      return createdBooking;
    });

    await renderAgenda({ createMeetingTrigger: 1 });

    // Fill New meeting form with pasted link
    const titleInput = container.querySelector<HTMLInputElement>("#meeting-title")!;
    const guestInput = container.querySelector<HTMLInputElement>("#meeting-guest-name")!;
    const emailInput = container.querySelector<HTMLInputElement>("#meeting-guest-email")!;
    const companyInput = container.querySelector<HTMLInputElement>("#meeting-guest-company")!;
    const dateInput = container.querySelector<HTMLInputElement>("#meeting-date")!;
    const timeInput = container.querySelector<HTMLInputElement>("#meeting-time")!;
    const urlInput = container.querySelector<HTMLInputElement>(
      '[data-testid="meeting-url-input"]',
    )!;

    await act(async () => {
      setInputValue(titleInput, "Kickoff Enterprise");
      setInputValue(guestInput, "Renan");
      setInputValue(emailInput, "renan@acme.com.br");
      setInputValue(companyInput, "Acme Enterprise");
      setInputValue(dateInput, dateKey);
      setInputValue(timeInput, "11:00");
      setInputValue(urlInput, "https://meet.google.com/new-link-xyz");
    });

    const form = container.querySelector<HTMLFormElement>('[data-testid="create-meeting-form"]')!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(api.bookings.create).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Kickoff Enterprise",
        guestName: "Renan",
        guestEmail: "renan@acme.com.br",
        guestCompany: "Acme Enterprise",
        meetingUrl: "https://meet.google.com/new-link-xyz",
      }),
    );

    // Agenda automatically jumps to the created meeting's week and shows it with its link!
    const row = container.querySelector('[data-testid="booking-row-bk-created-9"]');
    expect(row).not.toBeNull();
    expect(row?.textContent).toContain("Kickoff Enterprise");
    expect(
      container
        .querySelector<HTMLAnchorElement>('[data-testid="booking-join-bk-created-9"]')
        ?.getAttribute("href"),
    ).toBe("https://meet.google.com/new-link-xyz");
  });

  it("regression: shows upcoming meeting jump banner when current week is empty and jumps to it on click", async () => {
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 10);
    const futureBooking = makeBooking({
      id: "bk-next-week",
      title: "Reunião segunda",
      startsAt: futureDate.toISOString(),
      endsAt: new Date(futureDate.getTime() + 30 * 60_000).toISOString(),
    });

    let jumped = false;
    api.bookings.list.mockImplementation(async (input?: { limit?: number }) => {
      if (input?.limit === 1) return [futureBooking];
      return jumped ? [futureBooking] : [];
    });

    await renderAgenda();

    const jumpBanner = container.querySelector('[data-testid="agenda-upcoming-jump"]');
    expect(jumpBanner).not.toBeNull();
    expect(jumpBanner?.textContent).toContain("Reunião segunda");

    jumped = true;
    const goBtn = [...jumpBanner!.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.includes("Go to date"),
    );
    await act(async () => goBtn?.click());
    await flush();

    expect(container.querySelector('[data-testid="booking-row-bk-next-week"]')).not.toBeNull();
  });

  it("offers automatic Meet/Teams link generation when a calendar is connected", async () => {
    const today = new Date();
    api.bookings.calendarEvents.mockResolvedValue({
      connectedCalendars: [
        { connectionId: "conn-g", provider: "googlecalendar", displayName: "Google Agenda" },
        { connectionId: "conn-o", provider: "outlook", displayName: "Outlook" },
      ],
      composioAvailable: true,
      events: [],
      syncedAt: today.toISOString(),
      warning: null,
    });
    api.bookings.create.mockResolvedValue(
      makeBooking({
        id: "bk-teams",
        title: "Demo Teams",
        externalProvider: "outlook",
        externalEventId: "out-ev-1",
        meetingUrl: "https://teams.microsoft.com/l/meetup-join/generated",
      }),
    );

    await renderAgenda({ createMeetingTrigger: 1 });

    // Defaults to generate mode and lets user choose Outlook (Teams)
    const providerSelect = container.querySelector<HTMLSelectElement>(
      '[data-testid="meeting-provider-select"]',
    );
    expect(providerSelect).not.toBeNull();

    await act(async () => {
      setInputValue(container.querySelector<HTMLInputElement>("#meeting-title")!, "Demo Teams");
      setInputValue(container.querySelector<HTMLInputElement>("#meeting-guest-name")!, "Maria");
      setInputValue(
        container.querySelector<HTMLInputElement>("#meeting-guest-email")!,
        "maria@beta.com",
      );
      setInputValue(container.querySelector<HTMLInputElement>("#meeting-guest-company")!, "Beta");
      setInputValue(providerSelect!, "outlook");
    });

    const form = container.querySelector<HTMLFormElement>('[data-testid="create-meeting-form"]')!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(api.bookings.create).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Demo Teams",
        generateMeetingLink: true,
        calendarProvider: "outlook",
      }),
    );
  });
});
