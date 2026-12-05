import type { ConnectorLink, ConnectorProviderState } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { connectorStatus } from "./connector-store-panel";
import { serverOf } from "./email-connector-panel";
import { asLoginState } from "./linkedin-connector-panel";
import { groupId } from "./whatsapp-connector-panel";
import { whatsappDigits } from "./whatsapp-link-dialog";

function link(status: ConnectorLink["status"]): ConnectorLink {
  return {
    id: `link-${status}`,
    provider: "whatsapp",
    mode: "personal",
    transport: "matrix",
    status,
    enabled: true,
    address: null,
    displayName: null,
    statusReactions: true,
    workingMessage: false,
    connectedAt: null,
    allowedSenders: [],
    pendingRequests: [],
  };
}

function state(
  links: ConnectorLink[],
  overrides: Partial<ConnectorProviderState> = {},
): ConnectorProviderState {
  return {
    provider: "whatsapp",
    bridgeAvailable: true,
    fallbackAvailable: false,
    links,
    ...overrides,
  };
}

describe("connectorStatus", () => {
  it("ignores a link still being made", () => {
    expect(connectorStatus(state([link("pending")]))).toBe("idle");
  });

  it("asks for attention when any link was dropped", () => {
    expect(connectorStatus(state([link("connected"), link("attention")]))).toBe("attention");
  });

  it("is connected with a working link", () => {
    expect(connectorStatus(state([link("connected")]))).toBe("connected");
  });

  it("is unavailable when the server has no way to link", () => {
    expect(connectorStatus(state([], { bridgeAvailable: false }))).toBe("unavailable");
    expect(connectorStatus(state([], { provider: "email", bridgeAvailable: false }))).toBe("idle");
  });
});

describe("whatsappDigits", () => {
  it("keeps the digits of a number with its country code", () => {
    expect(whatsappDigits("+55 11 91234-5678")).toBe("5511912345678");
  });

  it("refuses numbers too short or too long", () => {
    expect(whatsappDigits("1234")).toBeNull();
    expect(whatsappDigits("1234567890123456")).toBeNull();
  });
});

describe("groupId", () => {
  it("accepts a WhatsApp group id with or without its suffix", () => {
    expect(groupId(" 120363000000000000@g.us ")).toBe("120363000000000000@g.us");
    expect(groupId("120363000000000000")).toBe("120363000000000000@g.us");
  });

  it("refuses anything else", () => {
    expect(groupId("my group")).toBeNull();
    expect(groupId("5511912345678@s.whatsapp.net")).toBeNull();
  });
});

describe("serverOf", () => {
  it("reads a filled-in server", () => {
    expect(serverOf({ host: " imap.example.com ", port: "993", security: "tls" })).toEqual({
      host: "imap.example.com",
      port: 993,
      security: "tls",
    });
  });

  it("refuses a missing host or a bad port", () => {
    expect(serverOf({ host: "", port: "993", security: "tls" })).toBeNull();
    expect(serverOf({ host: "smtp.example.com", port: "70000", security: "starttls" })).toBeNull();
  });
});

describe("asLoginState", () => {
  it("turns a finished link into a connected login", () => {
    expect(
      asLoginState({ status: "linked", linkId: "l1", address: null, transport: "matrix" }),
    ).toEqual({ status: "connected" });
  });

  it("throws the server's reason when the link failed", () => {
    expect(() =>
      asLoginState({ status: "failed", linkId: "l1", error: "blocked", transport: "matrix" }),
    ).toThrow("blocked");
  });
});
