import { describe, expect, it } from "vitest";
import {
  addressKey,
  channelOfKind,
  handleKindForChannel,
  isReachableContact,
  isUsableAddress,
  reachableChannels,
} from "./contact-addresses.js";

describe("contact addresses", () => {
  it("compares a Brazilian number with and without the country code", () => {
    expect(addressKey("phone", "+55 (11) 98765-4321")).toBe(addressKey("phone", "11987654321"));
    expect(addressKey("phone", "+351 912 345 678")).toBe("351912345678");
  });

  it("compares an e-mail ignoring case and a profile ignoring its scheme and slash", () => {
    expect(addressKey("email", " Ana@Acme.com ")).toBe("ana@acme.com");
    expect(addressKey("linkedin", "https://www.linkedin.com/in/ana/")).toBe(
      addressKey("linkedin", "linkedin.com/in/ana?utm=x"),
    );
  });

  it("knows which kind of address a channel uses, and the channel a kind implies", () => {
    expect(handleKindForChannel("whatsapp")).toBe("phone");
    expect(handleKindForChannel("phone")).toBe("phone");
    expect(handleKindForChannel("email")).toBe("email");
    expect(channelOfKind("call")).toBe("phone");
    expect(channelOfKind("email_received")).toBe("email");
    expect(channelOfKind("message_sent")).toBeNull();
    expect(channelOfKind("note")).toBeNull();
  });

  it("tells a usable address from a typo", () => {
    expect(isUsableAddress("phone", "(11) 3333-4444")).toBe(true);
    expect(isUsableAddress("phone", "3333")).toBe(false);
    expect(isUsableAddress("email", "ana@acme.com")).toBe(true);
    expect(isUsableAddress("email", "ana@acme")).toBe(false);
    expect(isUsableAddress("linkedin", "linkedin.com/in/ana")).toBe(true);
  });
});

describe("who a sequence can reach", () => {
  it("reaches an e-mail and a LinkedIn profile, and a phone only once it is known to be on WhatsApp", () => {
    expect(
      reachableChannels({ email: "ana@acme.com", linkedinUrl: "linkedin.com/in/ana" }),
    ).toEqual({
      email: true,
      linkedin: true,
      whatsapp: false,
    });
    expect(reachableChannels({ phone: "+55 11 98765-4321" }).whatsapp).toBe(false);
    expect(
      reachableChannels({ phone: "+55 11 98765-4321", whatsappStatus: "unavailable" }).whatsapp,
    ).toBe(false);
    expect(
      reachableChannels({ phone: "+55 11 98765-4321", whatsappStatus: "valid" }).whatsapp,
    ).toBe(true);
  });

  it("counts an extra e-mail or profile among the handles, and ignores an address that cannot be used", () => {
    expect(isReachableContact({ handles: [{ kind: "email", value: "b@acme.com" }] })).toBe(true);
    expect(
      isReachableContact({ handles: [{ kind: "linkedin", value: "https://x.com/ana" }] }),
    ).toBe(false);
    expect(isReachableContact({ email: "not-an-email", phone: "123" })).toBe(false);
    expect(isReachableContact({})).toBe(false);
  });
});
