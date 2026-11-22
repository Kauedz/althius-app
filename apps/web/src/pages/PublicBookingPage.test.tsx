// @vitest-environment jsdom

import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/features", () => ({
  AGENDA_ENABLED: true,
  INBOX_ENABLED: false,
}));

vi.mock("@althius/ui-web", () => ({
  Button: ({
    variant: _v,
    size: _s,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => <button {...props} />,
  Field: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  FieldLabel: ({ children, htmlFor, ...props }: ComponentProps<"label">) => (
    <label htmlFor={htmlFor} {...props}>
      {children}
    </label>
  ),
  Input: (props: ComponentProps<"input">) => <input {...props} />,
  Textarea: (props: ComponentProps<"textarea">) => <textarea {...props} />,
}));

import { PublicBookingPage } from "./PublicBookingPage";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("PublicBookingPage", () => {
  it("loads slots, books a meeting without login, and supports token cancellation", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/book") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            booking: {
              id: "bk_1",
              status: "scheduled",
              startsAt: "2026-11-24T13:00:00.000Z",
              endsAt: "2026-11-24T13:30:00.000Z",
              timezone: "America/Sao_Paulo",
              calendarSlug: "demo-1234567890",
              calendarName: "Demo 30 min",
              spaceName: "Althius Studio",
              hostName: "Ana Silva",
              meetingUrl: "https://meet.google.com/abc",
              guestName: "Carlos",
              guestEmail: "carlos@acme.com",
              guestCompany: "Acme",
              guestPhone: null,
              notes: null,
              cancelReason: null,
              manageToken: "tok_123456789012345678901234",
            },
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/cancel") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            booking: {
              id: "bk_1",
              status: "cancelled",
              startsAt: "2026-11-24T13:00:00.000Z",
              endsAt: "2026-11-24T13:30:00.000Z",
              timezone: "America/Sao_Paulo",
              calendarSlug: "demo-1234567890",
              calendarName: "Demo 30 min",
              spaceName: "Althius Studio",
              hostName: "Ana Silva",
              meetingUrl: null,
              guestName: "Carlos",
              guestEmail: "carlos@acme.com",
              guestCompany: "Acme",
              guestPhone: null,
              notes: null,
              cancelReason: null,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          calendar: {
            slug: "demo-1234567890",
            name: "Demo 30 min",
            description: "Conversa inicial",
            spaceName: "Althius Studio",
            durationMinutes: 30,
            timezone: "America/Sao_Paulo",
            maxAdvanceDays: 30,
            hasMeetingUrl: true,
          },
          slots: [
            {
              startsAt: "2026-11-24T13:00:00.000Z",
              endsAt: "2026-11-24T13:30:00.000Z",
              localDate: "2026-11-24",
              localTime: "10:00",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<PublicBookingPage slug="demo-1234567890" initialToken={null} />);
    });
    await flush();

    expect(container.textContent).toContain("Althius Studio");
    expect(container.textContent).toContain("Demo 30 min");
    expect(container.textContent).not.toMatch(/\bcrm\b/i);

    const slotBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="slot-2026-11-24-10:00"]',
    );
    expect(slotBtn).not.toBeNull();
    await act(async () => {
      slotBtn!.click();
    });

    const setInput = async (id: string, value: string) => {
      const el = container.querySelector<HTMLInputElement>(`#${id}`)!;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      await act(async () => {
        setter?.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await setInput("guest-name", "Carlos");
    await setInput("guest-email", "carlos@acme.com");
    await setInput("guest-company", "Acme");

    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(container.querySelector('[data-testid="booking-confirmed"]')).not.toBeNull();
    expect(container.textContent).toContain("Reunião agendada");
    expect(container.textContent).toContain("Ana Silva");

    // Cancel flow via token
    const cancelBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Cancelar reunião"),
    );
    await act(async () => {
      cancelBtn!.click();
    });
    const confirmCancelForm = container.querySelector("form")!;
    await act(async () => {
      confirmCancelForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(container.textContent).toContain("Reunião cancelada");
  });
});
