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

function withScrollBox<T>(height: number, run: () => T): T {
  const names = ["scrollHeight", "scrollTop", "clientHeight"] as const;
  const descriptors = names.map(
    (name) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const,
  );
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get: () => height,
  });
  Object.defineProperty(HTMLElement.prototype, "scrollTop", {
    configurable: true,
    writable: true,
    value: 0,
  });
  try {
    return run();
  } finally {
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
      else Reflect.deleteProperty(HTMLElement.prototype, name);
    }
  }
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
        channel: "whatsapp",
        contactId: "c-1",
        occurredAt: `2026-10-20T12:${String(index).padStart(2, "0")}:00.000`,
        note: `mensagem ${index}`,
        ...extra,
      }),
    );

  it("shows only inbound replies across email, LinkedIn, and WhatsApp, hiding outbound sends", () => {
    render({
      contacts: [person],
      interactions: [
        interaction({
          id: "out-1",
          kind: "email_sent",
          channel: "email",
          contactId: "c-1",
          note: "Sent the proposal",
          occurredAt: "2026-10-20T15:00:00.000",
        }),
        interaction({
          id: "out-2",
          kind: "meeting",
          contactId: "c-1",
          note: "Alinhamento",
          occurredAt: "2026-10-20T14:30:00.000",
        }),
        interaction({
          id: "in-1",
          kind: "message_received",
          channel: "linkedin",
          contactId: "c-1",
          note: "Recebi seu convite, vamos conversar!",
          occurredAt: "2026-10-20T14:00:00.000",
        }),
      ],
    });
    const threads = [...container.querySelectorAll('[data-testid="inbox-thread"]')];
    expect(threads).toHaveLength(1);
    expect(threads[0]?.textContent).toContain("Rita Souza");
    expect(threads[0]?.textContent).toContain("Recebi seu convite, vamos conversar!");
    expect(container.textContent).not.toContain("Sent the proposal");
    expect(container.textContent).not.toContain("Alinhamento");
  });

  it("shows the empty state when there are no inbound replies", () => {
    render({
      interactions: [
        interaction({ id: "sent-only", kind: "email_sent", channel: "email", note: "Oi" }),
      ],
    });
    expect(container.textContent).toContain("No replies received yet");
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

  describe("as a unified replies inbox", () => {
    it("groups same-day messages from a lead and channel into one thread with full detail", () => {
      render({ contacts: [person], interactions: chat(40, { channel: "whatsapp" }) });
      const threads = [...container.querySelectorAll('[data-testid="inbox-thread"]')];
      expect(threads).toHaveLength(1);
      expect(threads[0]?.textContent).toContain("mensagem 39");
      expect(threads[0]?.textContent).toContain("40");
      expect(container.querySelectorAll('[data-testid="inbox-message"]')).toHaveLength(40);
    });

    it("separates threads by lead and channel, with Reply links and Next/Prev navigation", async () => {
      const other: Contact = {
        ...person,
        id: "c-2",
        name: "Bruno Lima",
        phone: "(11) 98888-7777",
        email: "bruno@acme.test",
        linkedinUrl: "linkedin.com/in/bruno",
      };
      render({
        contacts: [person, other],
        interactions: [
          interaction({
            id: "e-1",
            kind: "email_received",
            channel: "email",
            contactId: "c-1",
            note: "Resposta por email",
            occurredAt: "2026-10-20T10:00:00.000",
          }),
          interaction({
            id: "w-1",
            kind: "message_received",
            channel: "whatsapp",
            contactId: "c-2",
            note: "Oi pelo WhatsApp",
            occurredAt: "2026-10-20T11:00:00.000",
          }),
          interaction({
            id: "l-1",
            kind: "message_received",
            channel: "linkedin",
            contactId: "c-1",
            note: "Oi pelo LinkedIn",
            occurredAt: "2026-10-20T14:00:00.000",
          }),
        ],
      });
      const threads = [
        ...container.querySelectorAll<HTMLButtonElement>('[data-testid="inbox-thread"]'),
      ];
      expect(threads).toHaveLength(3);
      // Most recent thread is selected by default (Rita on LinkedIn)
      expect(container.querySelector("a")?.textContent).toBe("Reply on LinkedIn");
      expect(container.querySelector("a")?.getAttribute("href")).toBe(
        "https://linkedin.com/in/rita",
      );

      // Next moves to Bruno on WhatsApp
      await act(async () =>
        container
          .querySelector<HTMLButtonElement>('button[aria-label="Next conversation"]')
          ?.click(),
      );
      expect(container.querySelector("a")?.textContent).toBe("Reply on WhatsApp");
      expect(container.querySelector("a")?.getAttribute("href")).toBe(
        "https://wa.me/5511988887777",
      );

      // Clicking Email tab filters to Email thread
      await act(async () => {
        container.querySelector<HTMLButtonElement>('[role="tab"]:nth-of-type(2)')?.click();
      });
      expect(container.querySelectorAll('[data-testid="inbox-thread"]')).toHaveLength(1);
      expect(container.querySelector("a")?.textContent).toBe("Reply by email");
      expect(container.querySelector("a")?.getAttribute("href")).toBe("mailto:rita@acme.test");
    });

    it("filters by contact chips and by unnamed replies", async () => {
      const other: Contact = { ...person, id: "c-2", name: "Bruno Lima" };
      render({
        contacts: [person, other],
        interactions: [
          interaction({
            id: "a",
            kind: "email_received",
            channel: "email",
            contactId: "c-1",
            note: "Email da Rita",
            occurredAt: "2026-10-20T09:00:00.000",
          }),
          interaction({
            id: "b",
            kind: "message_received",
            channel: "whatsapp",
            contactId: "c-2",
            note: "WhatsApp do Bruno",
            occurredAt: "2026-10-20T10:00:00.000",
          }),
          interaction({
            id: "c",
            kind: "email_received",
            channel: "email",
            note: "Sem contato",
            occurredAt: "2026-10-20T11:00:00.000",
          }),
        ],
      });
      const chips = [...container.querySelectorAll("fieldset button")].map((chip) =>
        chip.textContent?.trim(),
      );
      expect(chips).toHaveLength(4);
      await act(async () => {
        const noContact = [
          ...container.querySelectorAll<HTMLButtonElement>("fieldset button"),
        ].find((b) => b.textContent?.includes("No contact"));
        noContact?.click();
      });
      expect(
        [...container.querySelectorAll('[data-testid="inbox-thread"]')].map((e) =>
          e.getAttribute("data-contact"),
        ),
      ).toEqual([""]);

      await act(async () => {
        const bruno = [...container.querySelectorAll<HTMLButtonElement>("fieldset button")].find(
          (b) => b.textContent?.includes("Bruno Lima"),
        );
        bruno?.click();
      });
      expect(
        [...container.querySelectorAll('[data-testid="inbox-thread"]')].map((e) =>
          e.getAttribute("data-contact"),
        ),
      ).toEqual(["c-2"]);
    });

    it("draws connector sources cleanly in the inbox header", () => {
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
      const source = container.querySelector('[data-testid="inbox-source"]');
      const mark = source?.querySelector("svg");
      expect(source?.textContent).toContain("HubSpot");
      expect(mark?.getAttribute("data-connector")).toBe("hubspot");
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

    it("says where a reply came from and marks manual entries", () => {
      render({
        contacts: [person],
        interactions: [
          interaction({
            id: "w-1",
            kind: "message_received",
            channel: "whatsapp",
            contactId: "c-1",
            address: "(11) 91234-5678",
            origin: "manual",
            occurredAt: "2026-10-20T09:00:00.000",
          }),
        ],
      });
      expect(container.textContent).toContain("+55 (11) 91234-5678");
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
  });

  describe("as a chat thread", () => {
    const other: Contact = {
      ...person,
      id: "c-2",
      name: "Bruno Lima",
      phone: "(11) 98888-7777",
      email: "bruno@acme.test",
      linkedinUrl: "linkedin.com/in/bruno",
    };

    it("shows the newest message first and the oldest last", () => {
      render({ contacts: [person], interactions: chat(3, { channel: "whatsapp" }) });
      const notes = [...container.querySelectorAll('[data-testid="inbox-message"] p')].map(
        (p) => p.textContent,
      );
      expect(notes).toEqual(["mensagem 2", "mensagem 1", "mensagem 0"]);
    });

    it("sorts conversations by their most recent message", () => {
      render({
        contacts: [person, other],
        interactions: [
          interaction({
            id: "a1",
            kind: "message_received",
            channel: "whatsapp",
            contactId: "c-1",
            note: "primeira da Rita",
            occurredAt: "2026-10-20T08:00:00.000",
          }),
          interaction({
            id: "a2",
            kind: "message_received",
            channel: "whatsapp",
            contactId: "c-1",
            note: "ultima da Rita",
            occurredAt: "2026-10-20T09:00:00.000",
          }),
          interaction({
            id: "b1",
            kind: "message_received",
            channel: "whatsapp",
            contactId: "c-2",
            note: "do Bruno",
            occurredAt: "2026-10-20T10:00:00.000",
          }),
        ],
      });
      const contacts = [...container.querySelectorAll('[data-testid="inbox-thread"]')].map((el) =>
        el.getAttribute("data-contact"),
      );
      expect(contacts).toEqual(["c-2", "c-1"]);
      expect(container.querySelector('[data-testid="inbox-message"] p')?.textContent).toBe(
        "do Bruno",
      );
    });

    it("opens the conversation at its top, on the newest message", () => {
      withScrollBox(1000, () => {
        render({ contacts: [person], interactions: chat(3, { channel: "whatsapp" }) });
        expect(
          container.querySelector<HTMLElement>('[data-testid="inbox-conversation"]')?.scrollTop,
        ).toBe(0);
      });
    });

    it("keeps the reader's place when a message arrives while they read further down", () => {
      withScrollBox(1000, () => {
        render({ contacts: [person], interactions: chat(2, { channel: "whatsapp" }) });
        const scroller = container.querySelector<HTMLElement>('[data-testid="inbox-conversation"]');
        if (!scroller) throw new Error("Missing conversation scroller");
        scroller.scrollTop = 400;
        render({ contacts: [person], interactions: chat(3, { channel: "whatsapp" }) });
        expect(scroller.scrollTop).toBe(400);
      });
    });

    it("shows a WhatsApp call from the person as a call, in the reader's words", () => {
      render({
        contacts: [person],
        interactions: [
          ...chat(1, { channel: "whatsapp" }),
          interaction({
            id: "call-1",
            kind: "call",
            channel: "whatsapp",
            contactId: "c-1",
            origin: "bridge",
            note: null,
            occurredAt: "2026-10-20T13:00:00.000",
          }),
        ],
      });
      const first = container.querySelector('[data-testid="inbox-message"] p');
      expect(first?.textContent).toBe("Incoming call");
      expect(container.querySelector('[data-testid="inbox-thread"]')?.textContent).toContain(
        "Incoming call",
      );
    });
  });

  it("turns on hearing of a contact's replies from the conversation", async () => {
    const onWatch = vi.fn();
    render({
      onWatch,
      watching: new Map([["c-1", false]]),
      interactions: [
        interaction({
          id: "i-3",
          kind: "message_received",
          channel: "whatsapp",
          contactId: "c-1",
          note: "Oi!",
          origin: "bridge",
          occurredAt: "2026-10-20T00:05:00.000Z",
        }),
      ],
    });
    const bell = container.querySelector<HTMLButtonElement>(
      "button[aria-label='Notify me when they reply']",
    );
    expect(bell?.getAttribute("aria-pressed")).toBe("false");
    await act(async () => bell?.click());
    expect(onWatch).toHaveBeenCalledWith("c-1", true);
  });

  it("shows a voice message as a player with its transcript, and names it in the list before it is transcribed", () => {
    render({
      interactions: [
        interaction({
          id: "v-1",
          kind: "message_received",
          channel: "whatsapp",
          contactId: "c-1",
          origin: "bridge",
          note: "Pode me ligar amanhã?",
          audio: { durationMs: 29000 },
          occurredAt: "2026-10-20T00:05:00.000Z",
        }),
      ],
    });
    expect(
      container.querySelector("button[aria-label='Play voice message']")?.textContent,
    ).toContain("0:29");
    expect(container.querySelector('[data-testid="inbox-message"] p')?.textContent).toBe(
      "Pode me ligar amanhã?",
    );

    render({
      interactions: [
        interaction({
          id: "v-2",
          kind: "message_received",
          channel: "whatsapp",
          contactId: "c-1",
          origin: "bridge",
          note: null,
          audio: { durationMs: null },
          occurredAt: "2026-10-20T00:06:00.000Z",
        }),
      ],
    });
    expect(container.querySelector('[data-testid="inbox-thread"]')?.textContent).toContain(
      "Voice message",
    );
  });

  it("does not offer to move a message to the other side: the inbox holds only what the person sent", () => {
    render({
      interactions: [
        interaction({
          id: "i-2",
          kind: "message_received",
          channel: "whatsapp",
          contactId: "c-1",
          note: "Oi!",
          origin: "bridge",
          occurredAt: "2026-10-20T00:05:00.000Z",
        }),
      ],
    });
    expect(container.textContent).not.toContain("Written by me");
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
