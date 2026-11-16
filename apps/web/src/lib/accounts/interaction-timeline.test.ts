import type { Contact, Interaction } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { linkOnChannel, replyLink } from "./contact-links";
import { buildTimeline } from "./interaction-timeline";

const contact = (overrides: Partial<Contact> = {}): Contact =>
  ({
    id: "c1",
    accountId: "a1",
    accountName: "Acme",
    name: "Larissa Santos",
    role: null,
    email: null,
    phone: null,
    linkedinUrl: null,
    ...overrides,
  }) as Contact;

let counter = 0;
const touch = (overrides: Partial<Interaction>): Interaction => {
  counter += 1;
  return {
    id: `i${String(counter).padStart(3, "0")}`,
    accountId: "a1",
    contactId: "c1",
    kind: "message_received",
    channel: "whatsapp",
    occurredAt: "2026-11-09T12:00:00.000",
    note: null,
    ...overrides,
  };
};

describe("linkOnChannel", () => {
  it("opens each channel the way it is opened", () => {
    const person = contact({
      email: "larissa@acme.test",
      phone: "(11) 91234-5678",
      linkedinUrl: "linkedin.com/in/larissa",
    });
    expect(linkOnChannel(person, "email")).toBe("mailto:larissa@acme.test");
    expect(linkOnChannel(person, "phone")).toBe("tel:11912345678");
    expect(linkOnChannel(person, "whatsapp")).toBe("https://wa.me/5511912345678");
    expect(linkOnChannel(person, "linkedin")).toBe("https://linkedin.com/in/larissa");
  });

  it("keeps a number that already has its country code, and refuses one too short to dial", () => {
    expect(linkOnChannel(contact({ phone: "+55 11 91234-5678" }), "whatsapp")).toBe(
      "https://wa.me/5511912345678",
    );
    expect(linkOnChannel(contact({ phone: "1234" }), "whatsapp")).toBeNull();
  });

  it("has no link where the contact has no address", () => {
    expect(linkOnChannel(contact(), "email")).toBeNull();
    expect(linkOnChannel(contact({ linkedinUrl: "javascript:alert(1)" }), "linkedin")).toBeNull();
  });
});

describe("replyLink", () => {
  it("uses the channel the touch happened on", () => {
    const person = contact({ email: "l@acme.test", phone: "11 91234-5678" });
    expect(replyLink("message_received", "email", person)).toEqual({
      channel: "email",
      href: "mailto:l@acme.test",
    });
  });

  it("works out the channel of an old touch: WhatsApp, then LinkedIn, then e-mail", () => {
    expect(replyLink("message_received", null, contact({ phone: "11 91234-5678" }))?.channel).toBe(
      "whatsapp",
    );
    expect(
      replyLink("message_received", null, contact({ linkedinUrl: "linkedin.com/in/l" }))?.channel,
    ).toBe("linkedin");
    expect(replyLink("message_received", null, contact({ email: "l@acme.test" }))?.channel).toBe(
      "email",
    );
    expect(replyLink("email_received", null, contact({ email: "l@acme.test" }))?.channel).toBe(
      "email",
    );
  });

  it("offers nothing without a contact or a way to reach them", () => {
    expect(replyLink("message_received", "whatsapp", undefined)).toBeNull();
    expect(replyLink("message_received", null, contact())).toBeNull();
  });
});

describe("buildTimeline", () => {
  it("makes a long chat a few entries, each holding its messages, newest first", () => {
    const chat = Array.from({ length: 40 }, (_, index) =>
      touch({
        occurredAt: `2026-11-09T12:${String(index).padStart(2, "0")}:00.000`,
        note: `mensagem ${index}`,
      }),
    );
    const [day] = buildTimeline(chat, [contact()]);
    expect(day?.count).toBe(40);
    expect(day?.entries).toHaveLength(1);
    const [entry] = day?.entries ?? [];
    expect(entry?.count).toBe(40);
    expect(entry?.notes[0]?.note).toBe("mensagem 39");
    expect(entry?.notes.at(-1)?.note).toBe("mensagem 0");
  });

  it("starts another entry after a long silence, for another person, or on another channel", () => {
    const entries = buildTimeline(
      [
        touch({ occurredAt: "2026-11-09T20:00:00.000", note: "noite" }),
        touch({ occurredAt: "2026-11-09T12:00:00.000", note: "meio-dia" }),
        touch({ occurredAt: "2026-11-09T11:50:00.000", contactId: "c2", note: "outro" }),
        touch({ occurredAt: "2026-11-09T11:40:00.000", channel: "linkedin", note: "outro canal" }),
        touch({ occurredAt: "2026-11-09T11:30:00.000", kind: "message_sent", note: "enviada" }),
      ],
      [contact(), contact({ id: "c2", name: "Paulo" })],
    )[0]?.entries;
    expect(entries?.map((entry) => entry.notes.map((note) => note.note))).toEqual([
      ["noite"],
      ["meio-dia"],
      ["outro"],
      ["outro canal"],
      ["enviada"],
    ]);
  });

  it("keeps sent and received messages as separate entries even on the same channel and hour", () => {
    const [day] = buildTimeline(
      [
        touch({
          kind: "message_sent",
          occurredAt: "2026-11-09T12:20:00.000",
          note: "mando o material",
        }),
        touch({
          kind: "message_received",
          occurredAt: "2026-11-09T12:15:00.000",
          note: "pode mandar",
        }),
        touch({
          kind: "message_received",
          occurredAt: "2026-11-09T12:10:00.000",
          note: "sim, tenho interesse",
        }),
        touch({ kind: "message_sent", occurredAt: "2026-11-09T12:00:00.000", note: "oi" }),
      ],
      [contact()],
    );
    expect(day?.entries).toHaveLength(3);
    expect(
      day?.entries.map((entry) => ({
        voice: entry.voice,
        notes: entry.notes.map((note) => note.note),
      })),
    ).toEqual([
      { voice: "workspace", notes: ["mando o material"] },
      { voice: "person", notes: ["pode mandar", "sim, tenho interesse"] },
      { voice: "workspace", notes: ["oi"] },
    ]);
  });

  it("keeps e-mails, calls and meetings as events of their own", () => {
    const [day] = buildTimeline(
      [
        touch({ kind: "email_received", channel: "email", occurredAt: "2026-11-09T12:05:00.000" }),
        touch({ kind: "email_received", channel: "email", occurredAt: "2026-11-09T12:00:00.000" }),
        touch({ kind: "call", channel: null, occurredAt: "2026-11-09T11:00:00.000" }),
      ],
      [contact({ phone: "11 91234-5678" })],
    );
    expect(day?.entries).toHaveLength(3);
    expect(day?.entries.at(-1)?.channel).toBe("phone");
  });

  it("groups by day, the newest day first, and counts touches rather than entries", () => {
    const days = buildTimeline(
      [
        touch({ occurredAt: "2026-11-08T22:00:00.000" }),
        touch({ occurredAt: "2026-11-09T09:00:00.000" }),
        touch({ occurredAt: "2026-11-09T09:10:00.000" }),
      ],
      [contact()],
    );
    expect(days.map((day) => [day.day, day.count, day.entries.length])).toEqual([
      ["2026-11-09", 2, 1],
      ["2026-11-08", 1, 1],
    ]);
  });

  it("is empty with nothing to show", () => {
    expect(buildTimeline([], [])).toEqual([]);
  });
});
