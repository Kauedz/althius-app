// @vitest-environment jsdom

import type { Contact, Interaction } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
    "message" in parts
      ? parts.message
      : parts.reduce(
          (text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`,
          "",
        );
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

    it("names you on a message you sent and the person on one they sent", () => {
      render({
        contacts: [person],
        interactions: [
          interaction({
            id: "out",
            kind: "email_sent",
            channel: "email",
            contactId: "c-1",
            note: "proposta",
            occurredAt: "2026-10-20T15:00:00.000",
          }),
          interaction({
            id: "in",
            kind: "message_received",
            channel: "whatsapp",
            contactId: "c-1",
            note: "oi",
            occurredAt: "2026-10-20T14:00:00.000",
          }),
        ],
      });
      const items = [
        ...container.querySelectorAll<HTMLElement>('[data-testid="interaction-entry"]'),
      ];
      expect(items[0]?.textContent).toContain("You");
      expect(items[0]?.textContent).toContain("Email sent");
      expect(items[0]?.textContent).not.toContain("Rita Souza");
      const email = items[0]?.querySelector("svg");
      expect(items[0]?.querySelector("[role='img']")?.getAttribute("aria-label")).toBe("Email");
      expect(email?.getAttribute("data-channel")).toBe("email");
      expect(email?.getAttribute("width")).toBe("20");
      // The very drawing of Contas remetentes: hand-drawn shapes in the brand colors, no filter.
      expect(email?.innerHTML).not.toContain("<filter");
      expect(email?.innerHTML.toUpperCase()).toContain("#EA4335");
      expect(items[1]?.textContent).toContain("Rita Souza");
      expect(items[1]?.textContent).toContain("Message received");
      const whatsapp = items[1]?.querySelector("svg");
      expect(items[1]?.querySelector("[role='img']")?.getAttribute("aria-label")).toBe("WhatsApp");
      expect(whatsapp?.getAttribute("data-channel")).toBe("whatsapp");
      expect(whatsapp?.getAttribute("width")).toBe("20");
      expect(whatsapp?.innerHTML.toUpperCase()).toContain("#25D366");
    });

    it("opens one conversation and names who spoke, oldest first", async () => {
      render({
        contacts: [person],
        interactions: [
          interaction({
            id: "a",
            kind: "message_sent",
            channel: "linkedin",
            contactId: "c-1",
            note: "segue o material",
            occurredAt: "2026-10-20T12:20:00.000",
          }),
          interaction({
            id: "b",
            kind: "message_received",
            channel: "linkedin",
            contactId: "c-1",
            note: "pode mandar",
            occurredAt: "2026-10-20T12:10:00.000",
          }),
          interaction({
            id: "c",
            kind: "message_sent",
            channel: "linkedin",
            contactId: "c-1",
            note: "oi Rita",
            occurredAt: "2026-10-20T12:00:00.000",
          }),
        ],
      });
      expect(container.querySelectorAll('[data-testid="interaction-entry"]')).toHaveLength(1);
      expect(container.textContent).toContain("You and Rita Souza");
      const marker = container.querySelector("[role='img']");
      expect(marker?.getAttribute("aria-label")).toBe("LinkedIn");
      const linkedin = marker?.querySelector("svg");
      expect(linkedin?.getAttribute("data-channel")).toBe("linkedin");
      expect(linkedin?.getAttribute("width")).toBe("20");
      expect(linkedin?.innerHTML.toUpperCase()).toContain("#0A66C2");
      const toggle = [...container.querySelectorAll("button")].find(
        (button) => button.textContent === "Show messages",
      );
      await act(async () => toggle?.click());
      const rows = [
        ...container.querySelectorAll<HTMLElement>('[data-testid="interaction-messages"] li'),
      ];
      expect(rows.map((row) => row.getAttribute("data-speaker"))).toEqual([
        "workspace",
        "person",
        "workspace",
      ]);
      expect(rows[0]?.textContent).toContain("You");
      expect(rows[0]?.textContent).toContain("oi Rita");
      expect(rows[1]?.textContent).toContain("Rita Souza");
      expect(rows[1]?.textContent).toContain("pode mandar");
      expect(rows[2]?.textContent).toContain("segue o material");
      expect(rows[0]?.className).toContain("self-end");
      expect(rows[0]?.className).toContain("bg-foreground");
      expect(rows[1]?.className).toContain("self-start");
      expect(rows[1]?.className).toContain("bg-card");
    });

    it("names a call with a plain glyph, not a brand mark or a plate", () => {
      render({
        interactions: [
          interaction({
            id: "call-1",
            kind: "call",
            channel: "phone",
            occurredAt: "2026-10-20T09:00:00.000",
            note: "falamos do piloto",
          }),
          interaction({
            id: "meet-1",
            kind: "meeting",
            channel: null,
            occurredAt: "2026-10-20T08:00:00.000",
            note: "alinhamento",
          }),
        ],
      });
      const markers = [...container.querySelectorAll("[role='img']")];
      expect(markers.map((marker) => marker.getAttribute("aria-label"))).toEqual([
        "Phone",
        "Meeting",
      ]);
      for (const marker of markers) {
        expect(marker.className).not.toContain("rounded");
        expect(marker.className).toContain("bg-background");
        expect(marker.querySelector("[data-connector]")).toBeNull();
        expect(marker.querySelector("[data-channel]")).toBeNull();
      }
      expect(markers[0]?.querySelector("svg")?.getAttribute("data-mark")).toBe("phone");
      expect(markers[1]?.querySelector("svg")?.getAttribute("data-mark")).toBe("meeting");
      expect(markers[0]?.querySelector("svg")?.getAttribute("width")).toBe("20");
      for (const marker of markers) {
        const svg = marker.querySelector("svg");
        // Colored in with the ChannelMark pen, in the theme ink, not a grey wash.
        expect(svg?.querySelector("clipPath")).not.toBeNull();
        expect(svg?.getAttribute("class")).toContain("text-foreground");
        expect(svg?.innerHTML).toContain('fill="currentColor"');
        expect(svg?.querySelector("mask")).toBeNull();
      }
      expect(container.textContent).toContain("Call");
      expect(container.textContent).toContain("falamos do piloto");
    });

    it("draws a connector source with ConnectorMark at the channel size and no plate", () => {
      render({
        sources: [{ name: "HubSpot", slug: "hubspot" }],
        interactions: [
          interaction({
            id: "e-1",
            kind: "email_received",
            channel: "email",
            occurredAt: "2026-10-20T10:00:00.000",
          }),
        ],
      });
      const source = container.querySelector('[data-testid="interaction-source"]');
      const mark = source?.querySelector("svg");
      expect(source?.textContent).toContain("HubSpot");
      expect(mark?.getAttribute("data-connector")).toBe("hubspot");
      expect(mark?.getAttribute("width")).toBe("20");
      expect(source?.querySelector(".rounded-full")).toBeNull();
      expect(source?.querySelector("span")?.className).not.toContain("border");
      expect(container.querySelector('[data-channel="email"]')).not.toBeNull();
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
