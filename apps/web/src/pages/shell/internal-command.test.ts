import { describe, expect, it } from "vitest";
import { isInternalCommandText } from "./internal-command";

describe("isInternalCommandText", () => {
  it("identifies texts starting with call <tool_with_underscore>", () => {
    expect(isInternalCommandText("call discovery_round_run")).toBe(true);
    expect(isInternalCommandText("call discovery_round_run com maxResults=10")).toBe(true);
    expect(isInternalCommandText("call committee_find with accountId 123")).toBe(true);
    expect(isInternalCommandText("call account_mark_in_crm")).toBe(true);
  });

  it("identifies texts containing tool ids with using/usando accountId", () => {
    expect(isInternalCommandText("contact_add usando o accountId 123")).toBe(true);
    expect(isInternalCommandText("contact_add usando accountId acc_123")).toBe(true);
    expect(isInternalCommandText("sequence_propose usando accountId acc_456")).toBe(true);
    expect(
      isInternalCommandText(
        "Add each person with contact_add using that account id so they arrive",
      ),
    ).toBe(true);
    expect(
      isInternalCommandText("Propose the sequence with sequence_propose using that account id."),
    ).toBe(true);
    expect(
      isInternalCommandText("Record each new signal with signal_add using that account id."),
    ).toBe(true);
  });

  it("identifies standalone or leading internal command names", () => {
    expect(isInternalCommandText("committee_find")).toBe(true);
    expect(isInternalCommandText("committee_find: pass that account id")).toBe(true);
    expect(isInternalCommandText("signal_add")).toBe(true);
    expect(isInternalCommandText("signal_add (accountId, a short phrase, the source)")).toBe(true);
    expect(isInternalCommandText("discovery_round_run")).toBe(true);
  });

  it("identifies known connected app / company search synthetic starters", () => {
    expect(isInternalCommandText("Use estes apps conectados para achá-las: Apify.")).toBe(true);
    expect(isInternalCommandText("Use these connected apps to find them: Apify.")).toBe(true);
    expect(isInternalCommandText("Run the company search for Engenharia SP")).toBe(true);
  });

  it("does NOT match ordinary user conversation messages", () => {
    expect(isInternalCommandText("me explica a plataforma")).toBe(false);
    expect(isInternalCommandText("busque empresas em SP")).toBe(false);
    expect(isInternalCommandText("olá, como você funciona?")).toBe(false);
    expect(isInternalCommandText("call john at 5pm")).toBe(false);
    expect(isInternalCommandText("call me tomorrow")).toBe(false);
    expect(isInternalCommandText("can we find a committee for this company?")).toBe(false);
    expect(isInternalCommandText("what is an account id?")).toBe(false);
    expect(isInternalCommandText("")).toBe(false);
    expect(isInternalCommandText("   ")).toBe(false);
  });
});
