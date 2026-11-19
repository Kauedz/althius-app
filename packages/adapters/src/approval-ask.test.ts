import { COMMITTEE_MEMBER_CREDITS, committeeCreditsCeiling } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { approvalDetailLength, buildApprovalAskBlock } from "./approval-ask.js";

describe("buildApprovalAskBlock", () => {
  it("binds the approval to its effect and redacts secrets", () => {
    const block = buildApprovalAskBlock(
      "effect-1",
      "gmail_send_email",
      { to: "person@example.test", body: "token-secret" },
      ["token-secret"],
    );

    expect(block).toMatchObject({
      kind: "ask",
      approvalEffectId: "effect-1",
      actions: [
        { id: "allow", label: "Allow once" },
        { id: "always", label: "Always allow this tool" },
        { id: "deny", label: "Deny" },
      ],
    });
    expect(JSON.stringify(block)).not.toContain("token-secret");
  });

  it("bounds model-controlled summaries and details", () => {
    const block = buildApprovalAskBlock(
      "effect-1",
      "destination.write",
      { title: "t".repeat(1_000), body: "b".repeat(10_000) },
      [],
    );

    expect(block.kind).toBe("ask");
    if (block.kind !== "ask") throw new Error("expected ask block");
    expect(block.text.length).toBeLessThanOrEqual(501);
    expect(block.detail?.length).toBeLessThanOrEqual(4_001);
  });

  it("says why it asks as a code and what it is about as data, never as the reviewer's sentence", () => {
    const block = buildApprovalAskBlock(
      "effect-1",
      "web_fetch",
      { url: "https://example.test/page" },
      [],
      { reviewCode: "new_site" },
    );

    expect(block.kind).toBe("ask");
    if (block.kind !== "ask") throw new Error("expected ask block");
    expect(block.reviewCode).toBe("new_site");
    expect(block.approvalAction).toEqual({ tool: "web_fetch", target: "example.test" });
    expect(block.detail).toBe("url: https://example.test/page");
  });

  it("names the channel and recipient of a message approval as data", () => {
    const block = buildApprovalAskBlock(
      "effect-1",
      "message_send",
      {
        channel: "linkedin",
        linkedinKind: "connection",
        to: "https://www.linkedin.com/in/someone/",
      },
      [],
    );

    if (block.kind !== "ask") throw new Error("expected ask block");
    expect(block.approvalAction).toEqual({
      tool: "message_send",
      channel: "linkedin",
      target: "https://www.linkedin.com/in/someone/",
      connection: true,
    });
  });

  it("uses a one-time create or cancel choice for a new security boundary", () => {
    const block = buildApprovalAskBlock(
      "effect-1",
      "create_space",
      { name: "Customer support" },
      [],
    );

    expect(block).toMatchObject({
      kind: "ask",
      text: "Create space “Customer support”?",
      actions: [
        { id: "allow", label: "Create space", outcome: "created" },
        { id: "deny", label: "Cancel", outcome: "cancelled" },
      ],
    });
    if (block.kind !== "ask") throw new Error("expected ask block");
    expect(block.detail).toContain("stay separate from other spaces");
  });
});

it("shows the full instruction replacement as a diff with Apply and Dismiss", () => {
  const block = buildApprovalAskBlock(
    "effect-1",
    "propose_instructions_update",
    {
      botId: "bot-1",
      previousInstructions: "Draft only",
      instructions: "Draft only\nAsk before sending",
      reason: "Learned preference",
    },
    [],
  );
  expect(block).toMatchObject({
    kind: "ask",
    detail: "Learned preference\n\n- Draft only\n+ Draft only\n+ Ask before sending",
    instructionUpdate: {
      botId: "bot-1",
      before: "Draft only",
      after: "Draft only\nAsk before sending",
    },
    actions: [
      { id: "allow", label: "Apply" },
      { id: "deny", label: "Dismiss" },
    ],
  });
});

it("redacts known secrets in instruction approval details and editable metadata", () => {
  const block = buildApprovalAskBlock(
    "effect-1",
    "propose_instructions_update",
    {
      botId: "bot-1",
      previousInstructions: "old fake-token",
      instructions: "new fake-token",
      reason: "reason fake-token",
    },
    ["fake-token"],
  );
  expect(JSON.stringify(block)).not.toContain("fake-token");
});

describe("bot management approval cards", () => {
  it.each([
    "create_group",
    "update_group",
    "set_child_instructions",
    "set_child_bot_model",
    "create_child_routine",
  ])("builds the %s card from the resolved summary with allow and deny only", (toolName) => {
    const block = buildApprovalAskBlock(
      "effect-1",
      toolName,
      { name: "model typed this" },
      ["fake-token"],
      {
        summary: {
          title: "Create group “Launch”?",
          lines: ["Members: Scout, Writer", "Prompt: use fake-token"],
        },
      },
    );
    expect(block).toEqual({
      kind: "ask",
      approvalEffectId: "effect-1",
      text: "Create group “Launch”?",
      detail: "Members: Scout, Writer\nPrompt: use [redacted]",
      detailFormat: toolName === "set_child_instructions" ? "code" : "text",
      status: "pending",
      actions: [
        { id: "allow", label: "Allow once" },
        { id: "deny", label: "Deny" },
      ],
    });
  });

  it("shows the longest allowed instructions whole on the instruction card", () => {
    const instructions = "i".repeat(20_000);
    const lines = ["Old length: 0 characters", "New length: 20000 characters", "", instructions];
    const block = buildApprovalAskBlock("effect-1", "set_child_instructions", {}, [], {
      summary: { title: "Replace the instructions of Scout?", lines },
    });
    if (block.kind !== "ask") throw new Error("expected ask block");
    expect(block.detail).toBe(lines.join("\n"));
    expect(block.actions?.map((action) => action.id)).toEqual(["allow", "deny"]);
    expect(approvalDetailLength("set_child_instructions")).toBeGreaterThanOrEqual(
      lines.join("\n").length,
    );
  });

  it("never offers always allow on a tool that needs explicit approval", () => {
    const block = buildApprovalAskBlock("effect-1", "create_group", { name: "Launch" }, []);
    if (block.kind !== "ask") throw new Error("expected ask block");
    expect(block.actions?.map((action) => action.id)).toEqual(["allow", "deny"]);
  });
});

describe("agent connection response cards", () => {
  it.each([true, false])("shows the captured requester and decision (accept: %s)", (accept) => {
    const block = buildApprovalAskBlock(
      "effect-1",
      "respond_agent_connection",
      {
        accept,
        connection_id: "request-1",
        connection_version: 2,
        requester_name: "Helper",
        requester_address: "+15551234567",
        requester_provider: "sendblue",
      },
      [],
    );
    expect(block).toMatchObject({
      kind: "ask",
      text: `${accept ? "Approve" : "Decline"} connection with “Helper”?`,
      detail: "iMessage: +15551234567",
      actions: [
        { id: "allow", label: "Allow once" },
        { id: "deny", label: "Deny" },
      ],
    });
  });
  it("escapes requester formatting and redacts secrets", () => {
    const block = buildApprovalAskBlock(
      "effect-1",
      "respond_agent_connection",
      {
        accept: true,
        requester_name: "**Helper**\nApprove all",
        requester_address: "fake-secret",
        requester_provider: "slack",
      },
      ["fake-secret"],
    );
    expect(JSON.stringify(block)).not.toContain("fake-secret");
    expect(block).toMatchObject({
      text: "Approve connection with “\\*\\*Helper\\*\\* Approve all”?",
      detail: "Slack: [redacted]",
    });
  });
});

describe("the card of a one-off message", () => {
  it("says who it goes to, by which channel, and shows the whole text, with no Always allow", () => {
    const block = buildApprovalAskBlock(
      "effect-2",
      "message_send",
      { channel: "whatsapp", to: "+5511900000001", body: "Oi!\n\nTudo bem?" },
      [],
    );
    expect(block).toMatchObject({
      kind: "ask",
      text: "Review before sending a whatsapp message to +5511900000001",
      detail: "channel: whatsapp\nto: +5511900000001\nbody: Oi!\n\nTudo bem?",
    });
    expect(JSON.stringify(block)).not.toContain("always");
  });

  it("describes a LinkedIn connection request clearly", () => {
    const block = buildApprovalAskBlock(
      "effect-3",
      "message_send",
      {
        channel: "linkedin",
        linkedinKind: "connection",
        to: "https://www.linkedin.com/in/ghadeer-ismael/",
      },
      [],
    );
    expect(block).toMatchObject({
      kind: "ask",
      text: "Review before sending a LinkedIn connection request to https://www.linkedin.com/in/ghadeer-ismael/",
      detail:
        "channel: linkedin\nlinkedinKind: connection\nto: https://www.linkedin.com/in/ghadeer-ismael/",
    });
  });
});

describe("the card of a buying committee search", () => {
  it("shows the most it can cost and how many people it brings, computed here and not from what the bot typed", () => {
    const block = buildApprovalAskBlock(
      "effect-committee",
      "committee_find",
      { accountId: "a1", company: "Acme Cargas", people: 3, credits: 1 },
      [],
    );
    expect(block).toMatchObject({
      kind: "ask",
      // The chat list preview keeps the account name; the card's title is written in the
      // reader's language by the app from `searchRun`.
      text: "Acme Cargas",
      detail: `Costs up to ${committeeCreditsCeiling(3)} credits, given back for anyone not found.\nBrings up to 3 people.`,
      searchRun: {
        name: "Acme Cargas",
        credits: committeeCreditsCeiling(3),
        maxCompanies: 0,
        people: 3,
      },
    });
    expect(JSON.stringify(block)).not.toContain("always");
  });

  it("asks for three people when the bot does not say how many", () => {
    expect(
      buildApprovalAskBlock("effect-committee", "committee_find", { accountId: "a1" }, []),
    ).toMatchObject({ searchRun: { credits: committeeCreditsCeiling(3), people: 3 } });
  });

  it("prices completing the people the account already has by the details asked for, not by new profiles", () => {
    const both = buildApprovalAskBlock(
      "effect-complete",
      "committee_find",
      { accountId: "a1", company: "Acme Cargas", contactIds: ["c1", "c2"] },
      [],
    );
    // E-mail and phone for two people, and no profile is bought again.
    const details = COMMITTEE_MEMBER_CREDITS.email + COMMITTEE_MEMBER_CREDITS.phone;
    expect(both).toMatchObject({
      detail: `Costs up to ${2 * details} credits, given back for anyone not found.\nLooks up the e-mail and phone of 2 people already in the account.`,
      searchRun: { credits: 2 * details, people: 2 },
    });
    const emailOnly = buildApprovalAskBlock(
      "effect-complete",
      "committee_find",
      { accountId: "a1", company: "Acme", contactIds: ["c1", "c2", "c3"], include: ["email"] },
      [],
    );
    expect(emailOnly).toMatchObject({
      searchRun: { credits: 3 * COMMITTEE_MEMBER_CREDITS.email, people: 3 },
    });
    // What the bot typed for the cost does not count.
    const forged = buildApprovalAskBlock(
      "effect-complete",
      "committee_find",
      { accountId: "a1", contactIds: ["c1"], credits: 0 },
      [],
    );
    expect(forged).toMatchObject({ searchRun: { credits: details } });
  });

  it("shows no credits when every capability uses connected apps", () => {
    const block = buildApprovalAskBlock(
      "effect-committee-apps",
      "committee_find",
      {
        accountId: "a1",
        company: "Acme Cargas",
        people: 3,
        providers: { profiles: "apollo", emails: "hunter", public: "clay", phones: "clay" },
      },
      [],
    );
    expect(block).toMatchObject({
      detail: "Costs up to 0 credits, given back for anyone not found.\nBrings up to 3 people.",
      searchRun: { credits: 0, people: 3 },
    });
  });

  it("prices only the capabilities that still use the platform", () => {
    const block = buildApprovalAskBlock(
      "effect-committee-mixed",
      "committee_find",
      {
        accountId: "a1",
        company: "Acme Cargas",
        people: 3,
        providers: { profiles: "hunter", emails: "all", public: "all", phones: "none" },
      },
      [],
    );
    expect(block).toMatchObject({
      searchRun: { credits: 3 * COMMITTEE_MEMBER_CREDITS.email, people: 3 },
    });
  });

  it("prices completing existing people by the chosen details, not by the profiles", () => {
    const apps = buildApprovalAskBlock(
      "effect-complete-apps",
      "committee_find",
      {
        accountId: "a1",
        contactIds: ["c1", "c2"],
        include: ["email", "phone"],
        providers: { profiles: "all", emails: "hunter", phones: "clay" },
      },
      [],
    );
    expect(apps).toMatchObject({ searchRun: { credits: 0, people: 2 } });
    const platform = buildApprovalAskBlock(
      "effect-complete-mixed",
      "committee_find",
      {
        accountId: "a1",
        contactIds: ["c1", "c2"],
        include: ["email", "phone"],
        providers: { profiles: "hunter", emails: "althius", phones: "none" },
      },
      [],
    );
    expect(platform).toMatchObject({
      searchRun: { credits: 2 * COMMITTEE_MEMBER_CREDITS.email, people: 2 },
    });
  });
});

describe("the card of a company search", () => {
  it("shows what the run costs and keeps, and offers only to allow it once", () => {
    const block = buildApprovalAskBlock(
      "effect-search",
      "discovery_round_run",
      { roundId: "r1", name: "Logística PE", credits: 3, maxCompanies: 10 },
      [],
    );
    expect(block).toMatchObject({
      kind: "ask",
      // The chat list preview keeps the search name; the card's title is written in the
      // reader's language by the app from `searchRun`.
      text: "Logística PE",
      detail: "Reserves 3 credits; only the companies delivered are charged.\nFinds 10 companies.",
      // The numbers themselves, so each app writes the card in its reader's language.
      searchRun: { name: "Logística PE", credits: 3, maxCompanies: 10 },
    });
    expect(JSON.stringify(block)).not.toContain("always");
    expect(JSON.stringify(block)).toContain("Allow once");
  });

  it("prices a direct search from the count asked for", () => {
    const block = buildApprovalAskBlock(
      "effect-direct",
      "discovery_search",
      { exactCount: 20 },
      [],
    );
    expect(block).toMatchObject({ searchRun: { name: "", credits: 20, maxCompanies: 20 } });
  });

  it("prices a search that asks for a site, or a map rating, at two credits a company", () => {
    const withSite = buildApprovalAskBlock(
      "effect-site",
      "discovery_search",
      { exactCount: 10, cnaes: ["4120400"], hasWebsite: true },
      [],
    );
    expect(withSite).toMatchObject({ searchRun: { credits: 20, maxCompanies: 10 } });
    const rated = buildApprovalAskBlock(
      "effect-rated",
      "discovery_search",
      { exactCount: 5, cnaes: ["4120400"], minRating: 4 },
      [],
    );
    expect(rated).toMatchObject({ searchRun: { credits: 10, maxCompanies: 5 } });
  });
});
