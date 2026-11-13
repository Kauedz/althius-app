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

import { chooseOption } from "../../lib/select-test-utils";
import { AccountInteractions, draftToInput, emptyDraft, NO_CONTACT } from "./account-interactions";

const button = (text: string, scope: ParentNode = container) =>
  [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
    (entry) => entry.textContent?.trim() === text,
  );
/** A choice of the record form, which lives in a dialog outside the container. */
const toggle = (label: string) =>
  document.querySelector<HTMLButtonElement>(`[role="dialog"] button[aria-label="${label}"]`);
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

async function openForm() {
  await act(async () => button("Record")?.click());
}
async function press(label: string) {
  const target = toggle(label);
  if (!target) throw new Error(`Missing choice ${label}`);
  await act(async () => target.click());
}
async function submitForm() {
  const submit = dialog()?.querySelector<HTMLButtonElement>('button[type="submit"]');
  await act(async () => submit?.click());
}
function type(input: HTMLInputElement | null | undefined, value: string) {
  if (!input) throw new Error("Missing input");
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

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

  it("records a meeting from the form", async () => {
    const onCreate = vi.fn(async () => {});
    render({ onCreate });
    await openForm();
    await press("Meeting");
    await submitForm();
    expect(onCreate).toHaveBeenCalledWith({
      accountId: "acc-1",
      kind: "meeting",
      occurredAt: expect.any(String),
    });
  });

  it("hides the form for an archived account", () => {
    render({ archived: true });
    expect(button("Record")).toBeUndefined();
    expect(document.querySelector("form")).toBeNull();
  });

  it("marks the chosen option of the form strongly, with the primary pair", async () => {
    render();
    await openForm();
    const chosen = toggle("Message");
    expect(chosen?.getAttribute("aria-pressed")).toBe("true");
    expect(chosen?.className).toContain("aria-pressed:bg-primary");
    expect(chosen?.className).toContain("aria-pressed:text-primary-foreground");
    expect(toggle("Meeting")?.getAttribute("aria-pressed")).toBe("false");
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
      // The latest three read at once; the rest opens on demand.
      expect(container.querySelectorAll('[data-testid="interaction-messages"] li')).toHaveLength(3);
      await act(async () => button("Show the whole conversation (40)")?.click());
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

    it("works out where an old reply came from, and only opens the chat after what you sent", () => {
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
            occurredAt: "2026-10-20T06:00:00.000",
          }),
        ],
      });
      const links = [...container.querySelectorAll("a")].map((link) => link.textContent);
      expect(links).toEqual(["Reply on WhatsApp", "Open on WhatsApp"]);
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
      expect(items[0]?.textContent).toContain("You to Rita Souza");
      expect(items[0]?.textContent).toContain("Email sent");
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

    it("records a WhatsApp the person sent, at the number it came from", async () => {
      const onCreate = vi.fn(async () => {});
      render({ onCreate, contacts: [person] });
      await openForm();
      await chooseOption("Contact", "c-1", dialog() ?? document);
      await press("WhatsApp");
      await press("Rita Souza sent it");
      await submitForm();
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: "acc-1",
          kind: "message_received",
          channel: "whatsapp",
          contactId: "c-1",
          address: "(11) 91234-5678",
        }),
      );
    });

    it("keeps a new number typed in the form as one more of the contact's", async () => {
      const onCreate = vi.fn(async () => {});
      render({ onCreate, contacts: [person] });
      await openForm();
      await chooseOption("Contact", "c-1", dialog() ?? document);
      await chooseOption("Which number", "__other__", dialog() ?? document);
      const input = dialog()?.querySelector<HTMLInputElement>('input[type="tel"]');
      type(input, "12");
      const submit = dialog()?.querySelector<HTMLButtonElement>('button[type="submit"]');
      expect(submit?.disabled).toBe(true);
      expect(dialog()?.textContent).toContain("Type the number with the area code.");
      type(input, "(21) 99999-0000");
      expect(submit?.disabled).toBe(false);
      await submitForm();
      expect(onCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "message_sent",
          channel: "whatsapp",
          address: "(21) 99999-0000",
          rememberAddress: true,
        }),
      );
    });

    it("writes a note down as a note, about the person, with nothing to open", () => {
      render({
        contacts: [person],
        interactions: [
          interaction({
            id: "n-1",
            kind: "note",
            contactId: "c-1",
            note: "Conversamos no evento",
            occurredAt: "2026-10-20T09:00:00.000",
          }),
        ],
      });
      const entry = container.querySelector('[data-testid="interaction-entry"]');
      expect(entry?.textContent).toContain("Note about Rita Souza");
      expect(entry?.textContent).toContain("Conversamos no evento");
      expect(entry?.querySelector("a")).toBeNull();
      expect(entry?.querySelector("svg")?.getAttribute("data-mark")).toBe("note");
    });

    it("says where a touch went and that it was recorded by hand", () => {
      render({
        contacts: [person],
        interactions: [
          interaction({
            id: "w-1",
            kind: "message_sent",
            channel: "whatsapp",
            contactId: "c-1",
            address: "(11) 91234-5678",
            origin: "manual",
            occurredAt: "2026-10-20T09:00:00.000",
          }),
        ],
      });
      expect(container.textContent).toContain("WhatsApp +55 (11) 91234-5678");
      expect(container.textContent).toContain("Recorded by hand");
    });

    it("asks which number when the person has more than one, the one used first", async () => {
      const twoPhones: Contact = {
        ...person,
        handles: [{ id: "h-1", kind: "phone", value: "(11) 3333-4444", label: "Comercial" }],
      };
      render({
        contacts: [twoPhones],
        interactions: [
          interaction({
            id: "w-1",
            kind: "message_received",
            channel: "whatsapp",
            contactId: "c-1",
            address: "1133334444",
            occurredAt: "2026-10-20T09:00:00.000",
          }),
        ],
      });
      expect(container.querySelector("a")).toBeNull();
      await act(async () => button("Reply on WhatsApp")?.click());
      const items = [...document.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]')];
      expect(document.body.textContent).toContain("Which number?");
      expect(items.map((item) => item.getAttribute("href"))).toEqual([
        "https://wa.me/551133334444",
        "https://wa.me/5511912345678",
      ]);
      expect(items[0]?.textContent).toContain("used in this conversation");
      expect(items[1]?.textContent).toContain("Main");
    });

    it("writes an e-mail in the connected Gmail, and in the mail app without one", () => {
      const emails = [
        interaction({
          id: "e-1",
          kind: "email_received",
          channel: "email",
          contactId: "c-1",
          occurredAt: "2026-10-20T09:00:00.000",
        }),
      ];
      render({ contacts: [person], interactions: emails, gmail: true });
      const link = container.querySelector("a");
      expect(link?.getAttribute("href")).toBe(
        "https://mail.google.com/mail/?view=cm&fs=1&to=rita%40acme.test",
      );
      expect(link?.getAttribute("target")).toBe("_blank");
      render({ contacts: [person], interactions: emails, gmail: false });
      expect(container.querySelector("a")?.getAttribute("href")).toBe("mailto:rita@acme.test");
    });

    it("filters by person by name, and by the touches with no one", async () => {
      const other: Contact = { ...person, id: "c-2", name: "Bruno Lima" };
      render({
        contacts: [person, other],
        interactions: [
          interaction({
            id: "a",
            kind: "call",
            contactId: "c-1",
            occurredAt: "2026-10-20T09:00:00.000",
          }),
          interaction({
            id: "b",
            kind: "call",
            contactId: "c-2",
            occurredAt: "2026-10-20T10:00:00.000",
          }),
          interaction({ id: "c", kind: "meeting", occurredAt: "2026-10-20T11:00:00.000" }),
        ],
      });
      const chips = [...container.querySelectorAll("fieldset button")].map((chip) =>
        chip.textContent?.trim(),
      );
      expect(chips).toEqual(["Everyone", "Rita Souza", "Bruno Lima", "No contact"]);
      await act(async () => button("No contact")?.click());
      const shown = [...container.querySelectorAll('[data-testid="interaction-entry"]')];
      expect(shown.map((entry) => entry.getAttribute("data-contact"))).toEqual([""]);
      await act(async () => button("Bruno Lima")?.click());
      expect(
        [...container.querySelectorAll('[data-testid="interaction-entry"]')].map((entry) =>
          entry.getAttribute("data-contact"),
        ),
      ).toEqual(["c-2"]);
    });

    it("shows no filter when everything is with one person", () => {
      render({ contacts: [person], interactions: chat(2, { kind: "call" }) });
      expect(container.querySelector("fieldset")).toBeNull();
    });
  });
});

describe("who sent what", () => {
  const mine = (overrides: Partial<Interaction>) =>
    interaction({
      kind: "message_sent",
      channel: "whatsapp",
      contactId: "c-1",
      note: "Oi, Rita",
      ...overrides,
    });
  const theirs = (overrides: Partial<Interaction>) =>
    interaction({
      id: "i-2",
      kind: "message_received",
      channel: "whatsapp",
      contactId: "c-1",
      note: "Oi!",
      occurredAt: "2026-10-20T00:05:00.000Z",
      ...overrides,
    });

  it("puts what the workspace wrote on its side and what the person wrote on theirs", () => {
    render({ interactions: [theirs({}), mine({ origin: "bridge" })] });
    const sides = [...container.querySelectorAll("[data-speaker]")].map((bubble) =>
      bubble.getAttribute("data-speaker"),
    );
    // Oldest first inside the conversation, each on its own side.
    expect(sides).toEqual(["workspace", "person"]);
  });

  it("names the bot that wrote to the person, and says You for a person of the workspace", () => {
    render({
      interactions: [mine({ author: { kind: "bot", name: "Sofia" } })],
    });
    expect(container.querySelector('[data-testid="interaction-entry"]')?.textContent).toContain(
      "Sofia",
    );
    render({ interactions: [mine({ author: { kind: "user", name: "Ana" } })] });
    const entry = container.querySelector('[data-testid="interaction-entry"]');
    expect(entry?.textContent).toContain("You");
    expect(entry?.textContent).not.toContain("Ana ");
  });

  it("offers to move a bridged message to the other side, and no other", async () => {
    const onFlip = vi.fn(async () => undefined);
    render({
      onFlip,
      interactions: [
        theirs({ origin: "bridge" }),
        mine({ id: "i-3", origin: "bot", occurredAt: "2026-10-20T00:10:00.000Z" }),
      ],
    });
    const flips = [
      ...container.querySelectorAll<HTMLButtonElement>("button[aria-label^='Written by']"),
    ];
    expect(flips.map((entry) => entry.getAttribute("aria-label"))).toEqual(["Written by me"]);
    await act(async () => flips[0]?.click());
    expect(onFlip).toHaveBeenCalledWith("i-2");
  });

  it("offers nothing on an archived account", () => {
    render({ archived: true, onFlip: vi.fn(), interactions: [theirs({ origin: "bridge" })] });
    expect(container.querySelector("button[aria-label^='Written by']")).toBeNull();
  });
});

describe("draftToInput", () => {
  const now = new Date(2026, 9, 20, 14, 30);
  const rita: Contact = { ...contact, phone: "(11) 91234-5678", email: "rita@acme.test" };

  it("records an e-mail received at the contact's address, at the day and time given", () => {
    const draft = {
      ...emptyDraft(now, "c-1"),
      what: "email" as const,
      direction: "received" as const,
      note: "  ok, pode mandar ",
    };
    expect(draftToInput("acc-1", draft, rita)).toEqual({
      accountId: "acc-1",
      kind: "email_received",
      channel: "email",
      contactId: "c-1",
      address: "rita@acme.test",
      occurredAt: new Date(2026, 9, 20, 14, 30).toISOString(),
      note: "ok, pode mandar",
    });
  });

  it("records a note with no channel and no address", () => {
    const input = draftToInput("acc-1", { ...emptyDraft(now, "c-1"), what: "note" }, rita);
    expect(input).toMatchObject({ kind: "note", contactId: "c-1" });
    expect(input).not.toHaveProperty("channel");
    expect(input).not.toHaveProperty("address");
  });

  it("keeps the filter value for no contact apart from a contact id", () => {
    expect(NO_CONTACT).not.toBe("");
  });
});
