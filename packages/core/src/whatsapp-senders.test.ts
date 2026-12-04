// Copiado do OpenBot: src/backend/messaging/whatsapp/whatsapp-senders.ts (regras de remetente) -> packages/core/src/whatsapp-senders.test.ts
import { describe, expect, it } from "vitest";
import { senderDecision, whatsAppNumberForms } from "./whatsapp-senders.js";

const base = {
  ownNumber: false,
  contacts: new Map<string, string>(),
  groups: new Set<string>(),
  readOnly: new Set<string>(),
};

describe("WhatsApp sender rules", () => {
  it("allows a personal number to chat with itself and ignores unknown people", () => {
    expect(
      senderDecision(base, {
        isGroup: false,
        chatJid: "123@s.whatsapp.net",
        authorNumber: "123",
        contactNumber: null,
        isSelfChat: true,
        fromMe: false,
      }),
    ).toEqual({ type: "allow" });
    expect(
      senderDecision(base, {
        isGroup: false,
        chatJid: "456@s.whatsapp.net",
        authorNumber: "456",
        contactNumber: null,
        isSelfChat: false,
        fromMe: false,
      }),
    ).toEqual({ type: "pair" });
  });

  it("does not pair unknown people on a bot-only number", () => {
    expect(
      senderDecision(
        { ...base, ownNumber: true },
        {
          isGroup: false,
          chatJid: "456@s.whatsapp.net",
          authorNumber: "456",
          contactNumber: null,
          isSelfChat: false,
          fromMe: false,
        },
      ),
    ).toEqual({ type: "ignore" });
  });

  it("matches Brazilian numbers with or without the ninth digit", () => {
    expect(whatsAppNumberForms("5511987654321")).toEqual(["5511987654321", "551187654321"]);
    expect(whatsAppNumberForms("551187654321")).toEqual(["551187654321", "5511987654321"]);
    expect(
      senderDecision(
        { ...base, contacts: new Map([["551187654321", "Contato"]]) },
        {
          isGroup: false,
          chatJid: "5511987654321@s.whatsapp.net",
          authorNumber: "5511987654321",
          contactNumber: null,
          isSelfChat: false,
          fromMe: false,
        },
      ),
    ).toEqual({ type: "allow" });
  });
});
