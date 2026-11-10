import type { Contact } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import {
  addressesOn,
  addressText,
  emailHref,
  formatPhone,
  replyTargets,
  sameAddress,
} from "./contact-links";

const ana: Pick<Contact, "email" | "phone" | "linkedinUrl" | "handles"> = {
  email: "ana@acme.com.br",
  phone: "(11) 98765-4321",
  linkedinUrl: "linkedin.com/in/ana",
  handles: [
    { id: "h1", kind: "phone", value: "+55 11 3333-4444", label: "Comercial" },
    { id: "h2", kind: "phone", value: "11987654321", label: null },
    { id: "h3", kind: "email", value: "ana.pessoal@gmail.com", label: "Pessoal" },
  ],
};

describe("contact addresses on screen", () => {
  it("lists every number once, the primary first, and serves WhatsApp and calls from them", () => {
    const whatsapp = addressesOn(ana, "whatsapp");
    expect(whatsapp.map((entry) => [entry.value, entry.primary])).toEqual([
      ["(11) 98765-4321", true],
      ["+55 11 3333-4444", false],
    ]);
    expect(whatsapp.map((entry) => entry.href)).toEqual([
      "https://wa.me/5511987654321",
      "https://wa.me/551133334444",
    ]);
    expect(addressesOn(ana, "phone").map((entry) => entry.href)).toEqual([
      "tel:11987654321",
      "tel:+551133334444",
    ]);
  });

  it("puts the address a touch used first and says which it was", () => {
    const targets = replyTargets("message_received", "whatsapp", ana, "1133334444");
    expect(targets?.used).toBe("+55 11 3333-4444");
    expect(targets?.options[0]?.label).toBe("Comercial");
    expect(replyTargets("email_received", null, ana, null)?.channel).toBe("email");
    expect(replyTargets("note", null, ana, null)).toBeNull();
  });

  it("writes a Brazilian number the way people do, and leaves others as typed", () => {
    expect(formatPhone("11987654321")).toBe("+55 (11) 98765-4321");
    expect(formatPhone("+55 11 3333-4444")).toBe("+55 (11) 3333-4444");
    expect(formatPhone("+351 912 345 678")).toBe("+351 912 345 678");
    expect(addressText("linkedin", "https://www.linkedin.com/in/ana/")).toBe("linkedin.com/in/ana");
  });

  it("compares addresses the way the person means them", () => {
    expect(sameAddress("phone", "+55 (11) 98765-4321", "11987654321")).toBe(true);
    expect(sameAddress("email", "Ana@Acme.com.br", "ana@acme.com.br")).toBe(true);
    expect(sameAddress("whatsapp", "11987654321", "11333344444")).toBe(false);
  });

  it("opens an e-mail in Gmail when it is connected, in the mail app otherwise", () => {
    expect(emailHref("ana+vendas@acme.com.br", true)).toBe(
      "https://mail.google.com/mail/?view=cm&fs=1&to=ana%2Bvendas%40acme.com.br",
    );
    expect(emailHref("ana@acme.com.br", false)).toBe("mailto:ana@acme.com.br");
  });
});
