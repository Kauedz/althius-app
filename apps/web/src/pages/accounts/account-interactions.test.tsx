// @vitest-environment jsdom

import type { Contact, Interaction } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { AccountInteractions } from "./account-interactions";

const interaction = (overrides: Partial<Interaction>): Interaction => ({
  id: "i-1",
  accountId: "acc-1",
  contactId: null,
  kind: "call",
  channel: null,
  occurredAt: "2026-10-20T00:00:00.000Z",
  note: null,
  ...overrides,
});

const contact: Contact = {
  id: "c-1",
  accountId: "acc-1",
  accountName: "Acme Cargas",
  name: "Rita Souza",
  role: null,
  email: null,
  phone: null,
  linkedinUrl: null,
  committeeRole: null,
  committeeStatus: null,
  createdAt: "",
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(props: Partial<Parameters<typeof AccountInteractions>[0]> = {}) {
  act(() =>
    root.render(
      <AccountInteractions
        accountId="acc-1"
        interactions={[]}
        contacts={[contact]}
        archived={false}
        onCreate={vi.fn()}
        {...props}
      />,
    ),
  );
}

describe("AccountInteractions", () => {
  it("lists interactions in the order given, naming the contact", () => {
    render({
      interactions: [
        interaction({ id: "i-2", kind: "meeting", contactId: "c-1" }),
        interaction({ id: "i-1", kind: "email_sent", note: "Sent the proposal" }),
      ],
    });
    const items = [...container.querySelectorAll("li")].map((item) => item.textContent ?? "");
    expect(items).toHaveLength(2);
    expect(items[0]).toContain("Meeting");
    expect(items[0]).toContain("Rita Souza");
    expect(items[1]).toContain("Email sent");
    expect(items[1]).toContain("Sent the proposal");
  });

  it("shows the empty state for no interactions", () => {
    render();
    expect(container.textContent).toContain("No interactions");
  });

  it("adds one from the form", async () => {
    const onCreate = vi.fn(async () => {});
    render({ onCreate });
    const kind = container.querySelector<HTMLSelectElement>('select[aria-label="Type"]');
    if (!kind) throw new Error("type select missing");
    await act(async () => {
      kind.value = "meeting";
      kind.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const add = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Add",
    );
    await act(async () => add?.click());
    expect(onCreate).toHaveBeenCalledWith({ accountId: "acc-1", kind: "meeting" });
  });

  it("hides the form for an archived account", () => {
    render({ archived: true });
    expect(container.querySelector("form")).toBeNull();
  });

  describe("as a timeline", () => {
    const person: Contact = {
      ...contact,
      phone: "(11) 91234-5678",
      email: "rita@acme.test",
      linkedinUrl: "linkedin.com/in/rita",
    };
    const chat = (count: number, extra: Partial<Interaction> = {}) =>
      Array.from({ length: count }, (_, index) =>
        interaction({
          id: `m-${String(index).padStart(3, "0")}`,
          kind: "message_received",
          contactId: "c-1",
          occurredAt: `2026-10-20T12:${String(index).padStart(2, "0")}:00.000`,
          note: `mensagem ${index}`,
          ...extra,
        }),
      );

    it("makes a long chat one entry that opens to its messages", async () => {
      render({ contacts: [person], interactions: chat(40, { channel: "whatsapp" }) });
      expect(container.querySelectorAll('[data-testid="interaction-entry"]')).toHaveLength(1);
      expect(container.textContent).toContain("40 messages");
      expect(container.querySelector('[data-testid="interaction-messages"]')).toBeNull();
      const toggle = [...container.querySelectorAll("button")].find(
        (button) => button.textContent === "Show messages",
      );
      await act(async () => toggle?.click());
      expect(container.querySelectorAll('[data-testid="interaction-messages"] li')).toHaveLength(
        40,
      );
    });

    it("keeps the timeline in a frame that scrolls", () => {
      render({ contacts: [person], interactions: chat(5) });
      const frame = container.querySelector('[data-testid="interaction-timeline"]');
      expect(frame?.className).toContain("overflow-y-auto");
      expect(frame?.className).toContain("max-h-");
    });

    it("lets the person answer a reply where it came from", () => {
      render({
        contacts: [person],
        interactions: [
          interaction({
            id: "e-1",
            kind: "email_received",
            channel: "email",
            contactId: "c-1",
            occurredAt: "2026-10-20T10:00:00.000",
          }),
          interaction({
            id: "w-1",
            kind: "message_received",
            channel: "whatsapp",
            contactId: "c-1",
            occurredAt: "2026-10-20T11:00:00.000",
          }),
          interaction({
            id: "l-1",
            kind: "message_received",
            channel: "linkedin",
            contactId: "c-1",
            occurredAt: "2026-10-20T14:00:00.000",
          }),
        ],
      });
      const links = [...container.querySelectorAll<HTMLAnchorElement>("a")].map((link) => [
        link.textContent,
        link.getAttribute("href"),
      ]);
      expect(links).toEqual([
        ["Reply on LinkedIn", "https://linkedin.com/in/rita"],
        ["Reply on WhatsApp", "https://wa.me/5511912345678"],
        ["Reply by email", "mailto:rita@acme.test"],
      ]);
    });

    it("works out where an old reply came from, and offers nothing for what the person sent", () => {
      render({
        contacts: [person],
        interactions: [
          interaction({
            id: "old",
            kind: "message_received",
            contactId: "c-1",
            occurredAt: "2026-10-20T11:00:00.000",
          }),
          interaction({
            id: "sent",
            kind: "message_sent",
            channel: "whatsapp",
            contactId: "c-1",
            occurredAt: "2026-10-20T10:00:00.000",
          }),
        ],
      });
      const links = [...container.querySelectorAll("a")].map((link) => link.textContent);
      expect(links).toEqual(["Reply on WhatsApp"]);
    });

    it("names the day and counts what happened in it", () => {
      render({ contacts: [person], interactions: chat(3) });
      expect(container.textContent).toContain("3 interactions");
    });

    it("records the channel chosen in the form", async () => {
      const onCreate = vi.fn(async () => {});
      render({ onCreate });
      const channel = container.querySelector<HTMLSelectElement>('select[aria-label="Channel"]');
      if (!channel) throw new Error("channel select missing");
      await act(async () => {
        channel.value = "whatsapp";
        channel.dispatchEvent(new Event("change", { bubbles: true }));
      });
      const add = [...container.querySelectorAll("button")].find(
        (button) => button.textContent === "Add",
      );
      await act(async () => add?.click());
      expect(onCreate).toHaveBeenCalledWith({
        accountId: "acc-1",
        kind: "call",
        channel: "whatsapp",
      });
    });
  });
});
