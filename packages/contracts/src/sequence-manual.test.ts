import { describe, expect, it } from "vitest";
import { manualSend, whatsappBlocks } from "./sequence-manual.js";

const contact = {
  email: "ana@acme.example",
  phone: "(11) 99999-8888",
  linkedinUrl: "https://www.linkedin.com/in/ana",
};

describe("manualSend", () => {
  it("opens a mailto with the subject and the body filled in", () => {
    const send = manualSend({
      channel: "email",
      linkedinKind: "message",
      subject: "Quick question",
      body: "Hi Ana,\n\nGot a minute?",
      contact,
    });
    expect(send).toEqual({
      url: "mailto:ana@acme.example?subject=Quick%20question&body=Hi%20Ana%2C%0D%0A%0D%0AGot%20a%20minute%3F",
    });
  });

  it("opens the WhatsApp chat with the first block and hands over the rest", () => {
    const send = manualSend({
      channel: "whatsapp",
      linkedinKind: "message",
      subject: null,
      body: "Hi Ana!\n\nSaw your launch.\n\nGot a minute?",
      contact,
    });
    expect(send?.url).toBe("https://wa.me/5511999998888?text=Hi%20Ana!");
    expect(send?.blocks).toEqual(["Hi Ana!", "Saw your launch.", "Got a minute?"]);
  });

  it("keeps a country code the number already has", () => {
    const send = manualSend({
      channel: "whatsapp",
      linkedinKind: "message",
      subject: null,
      body: "Hi",
      contact: { ...contact, phone: "+351 912 345 678" },
    });
    expect(send?.url).toBe("https://wa.me/351912345678?text=Hi");
  });

  it("opens the profile and copies the text for a LinkedIn message", () => {
    const send = manualSend({
      channel: "linkedin",
      linkedinKind: "message",
      subject: null,
      body: "Hi Ana",
      contact,
    });
    expect(send).toEqual({ url: contact.linkedinUrl, copy: "Hi Ana" });
  });

  it("opens the profile with nothing to copy for a plain connection request", () => {
    expect(
      manualSend({
        channel: "linkedin",
        linkedinKind: "connection",
        subject: null,
        body: "",
        contact,
      }),
    ).toEqual({ url: contact.linkedinUrl });
  });

  it("copies the note of a connection with a note", () => {
    expect(
      manualSend({
        channel: "linkedin",
        linkedinKind: "connection_note",
        subject: null,
        body: "Let's connect",
        contact,
      }),
    ).toEqual({ url: contact.linkedinUrl, copy: "Let's connect" });
  });

  it("has nothing to open when the contact lacks what the channel needs", () => {
    const none = { email: null, phone: null, linkedinUrl: null };
    for (const channel of ["email", "whatsapp", "linkedin"] as const) {
      expect(
        manualSend({ channel, linkedinKind: "message", subject: "S", body: "B", contact: none }),
      ).toBeNull();
    }
  });

  it("refuses a profile address that is not a web address", () => {
    expect(
      manualSend({
        channel: "linkedin",
        linkedinKind: "message",
        subject: null,
        body: "Hi",
        contact: { ...contact, linkedinUrl: "javascript:alert(1)" },
      }),
    ).toBeNull();
  });
});

describe("whatsappBlocks", () => {
  it("splits on blank lines and drops the empty ones", () => {
    expect(whatsappBlocks("  One\n\n\n\nTwo  \n\n \n\nThree\nstill three ")).toEqual([
      "One",
      "Two",
      "Three\nstill three",
    ]);
  });
});
