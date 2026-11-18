import type { MessageBlock } from "@althius/contracts";
import { isToolActivityBlock } from "@althius/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { builtinAgentTools } from "./builtin-tools.js";
import { longWorkProgressGuidance } from "./run-replies.js";
import {
  assistantImmediateAckEnabled,
  assistantTurnSeparator,
  botMessageOutcomeFromMidTurn,
  clampUserProgressMessage,
  extractNarrationText,
  finalBlocksAfterMidTurnProgress,
  isProgressMessageTruncated,
  isUserProgressClientNonce,
  MID_TURN_PROGRESS_MAX_PER_RUN,
  MID_TURN_PROGRESS_MIN_TURN_AGE_MS,
  messageUserMaxLength,
  midTaskMessagePrompt,
  midTurnProgressBudgetAllows,
  NARRATION_STATUS_MAX_LENGTH,
  narrationStatusLine,
  USER_PROGRESS_MESSAGE_MAX_LENGTH,
  userProgressClientNonce,
} from "./user-progress.js";

describe("clampUserProgressMessage", () => {
  it("trims and rejects empty text", () => {
    expect(clampUserProgressMessage("  hello  ")).toBe("hello");
    expect(clampUserProgressMessage("   ")).toBe("");
  });

  it("clamps long progress beats", () => {
    const clamped = clampUserProgressMessage("x".repeat(USER_PROGRESS_MESSAGE_MAX_LENGTH + 40));
    expect(clamped).toHaveLength(USER_PROGRESS_MESSAGE_MAX_LENGTH);
    expect(clamped.endsWith("…")).toBe(true);
  });

  it("clamps to a caller-supplied cap", () => {
    const clamped = clampUserProgressMessage("x".repeat(4_100), 4_000);
    expect(clamped).toHaveLength(4_000);
    expect(clamped.endsWith("…")).toBe(true);
    expect(clampUserProgressMessage("x".repeat(4_000), 4_000)).toHaveLength(4_000);
  });
});

describe("messageUserMaxLength", () => {
  afterEach(() => vi.unstubAllEnvs());

  const messageUserTool = () => {
    const tool = builtinAgentTools.find((entry) => entry.name === "message_user");
    if (!tool) throw new Error("missing message_user");
    return tool as typeof tool & {
      inputSchema: { properties: { message: { maxLength: number } } };
    };
  };

  it("defaults to 500 characters everywhere the model sees the cap", () => {
    vi.stubEnv("ALTHIUS_MESSAGE_USER_MAX_CHARS", undefined);
    expect(messageUserMaxLength()).toBe(USER_PROGRESS_MESSAGE_MAX_LENGTH);
    expect(messageUserTool().inputSchema.properties.message.maxLength).toBe(500);
    expect(messageUserTool().description).toContain("cut off silently at 500 characters");
    expect(longWorkProgressGuidance()).toContain("message_user is capped at 500 characters");
  });

  it("applies ALTHIUS_MESSAGE_USER_MAX_CHARS to the schema, description, and guidance", () => {
    vi.stubEnv("ALTHIUS_MESSAGE_USER_MAX_CHARS", " 4000 ");
    expect(messageUserMaxLength()).toBe(4_000);
    expect(messageUserTool().inputSchema.properties.message.maxLength).toBe(4_000);
    expect(messageUserTool().description).toContain("cut off silently at 4000 characters");
    expect(longWorkProgressGuidance()).toContain("message_user is capped at 4000 characters");
  });

  it.each(["", " ", "0", "-5", "12.5", "NaN", "Infinity", "lots", "4000chars", "1e3", "0x10"])(
    "falls back to 500 for ALTHIUS_MESSAGE_USER_MAX_CHARS=%j",
    (value) => {
      vi.stubEnv("ALTHIUS_MESSAGE_USER_MAX_CHARS", value);
      expect(messageUserMaxLength()).toBe(USER_PROGRESS_MESSAGE_MAX_LENGTH);
    },
  );
});

describe("isProgressMessageTruncated", () => {
  it("is false for text that fits", () => {
    expect(isProgressMessageTruncated("short update")).toBe(false);
    expect(isProgressMessageTruncated("x".repeat(USER_PROGRESS_MESSAGE_MAX_LENGTH))).toBe(false);
  });

  it("is true for text that would be cut off by clampUserProgressMessage", () => {
    const long = "x".repeat(USER_PROGRESS_MESSAGE_MAX_LENGTH + 1);
    expect(isProgressMessageTruncated(long)).toBe(true);
    expect(clampUserProgressMessage(long).endsWith("…")).toBe(true);
  });

  it("measures against a caller-supplied cap", () => {
    expect(isProgressMessageTruncated("x".repeat(4_000), 4_000)).toBe(false);
    expect(isProgressMessageTruncated("x".repeat(4_001), 4_000)).toBe(true);
  });
});

describe("midTurnProgressBudgetAllows", () => {
  it("stays silent while a turn is still fresh", () => {
    expect(midTurnProgressBudgetAllows(0, MID_TURN_PROGRESS_MIN_TURN_AGE_MS - 1)).toBe(false);
  });

  it("allows a few beats once a turn is long", () => {
    const age = MID_TURN_PROGRESS_MIN_TURN_AGE_MS;
    expect(midTurnProgressBudgetAllows(0, age)).toBe(true);
    expect(midTurnProgressBudgetAllows(MID_TURN_PROGRESS_MAX_PER_RUN - 1, age)).toBe(true);
  });

  it("stops posting once the per-run cap is reached", () => {
    const age = MID_TURN_PROGRESS_MIN_TURN_AGE_MS * 10;
    expect(midTurnProgressBudgetAllows(MID_TURN_PROGRESS_MAX_PER_RUN, age)).toBe(false);
    expect(midTurnProgressBudgetAllows(MID_TURN_PROGRESS_MAX_PER_RUN + 1, age)).toBe(false);
  });

  it("allows only the first immediate ack before 60s when ASSISTANT_IMMEDIATE_ACK is true", () => {
    expect(assistantImmediateAckEnabled({})).toBe(false);
    expect(assistantImmediateAckEnabled({ ASSISTANT_IMMEDIATE_ACK: "true" })).toBe(true);
    expect(assistantImmediateAckEnabled({ ASSISTANT_IMMEDIATE_ACK: "1" })).toBe(false);

    vi.stubEnv("ASSISTANT_IMMEDIATE_ACK", "true");
    try {
      expect(midTurnProgressBudgetAllows(0, 500)).toBe(true);
      expect(midTurnProgressBudgetAllows(1, 500)).toBe(false);
      expect(midTurnProgressBudgetAllows(1, MID_TURN_PROGRESS_MIN_TURN_AGE_MS)).toBe(true);
      expect(
        midTurnProgressBudgetAllows(
          MID_TURN_PROGRESS_MAX_PER_RUN,
          MID_TURN_PROGRESS_MIN_TURN_AGE_MS * 2,
        ),
      ).toBe(false);
      expect(longWorkProgressGuidance()).toContain("acknowledgement right away before starting");
      expect(longWorkProgressGuidance()).toContain("message_user is capped at 500 characters");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("extractNarrationText", () => {
  it("pulls text blocks and current text while keeping tool activity", () => {
    const { text, remaining } = extractNarrationText(
      [
        { kind: "text", text: "Checking calendars. " },
        { kind: "steps", steps: [{ label: "Web search", count: 1 }] },
        { kind: "text", text: "Found three options." },
      ],
      " Still looking.",
    );
    expect(text).toBe("Checking calendars. Found three options. Still looking.");
    expect(remaining).toEqual([{ kind: "steps", steps: [{ label: "Web search", count: 1 }] }]);
  });
});

describe("finalBlocksAfterMidTurnProgress", () => {
  it("drops a hollow final message that is only hidden tool activity", () => {
    const steps: MessageBlock = { kind: "steps", steps: [{ label: "Shell", count: 2 }] };
    expect(finalBlocksAfterMidTurnProgress([steps], true)).toEqual([]);
    expect(finalBlocksAfterMidTurnProgress([steps], false)).toEqual([steps]);
  });

  it("keeps a final answer alongside tool activity", () => {
    const blocks: MessageBlock[] = [
      { kind: "steps", steps: [{ label: "Web search", count: 1 }] },
      { kind: "text", text: "You are free Tuesday afternoon." },
    ];
    expect(finalBlocksAfterMidTurnProgress(blocks, true)).toEqual(blocks);
    expect(isToolActivityBlock(blocks[0]!)).toBe(true);
  });
});

describe("botMessageOutcomeFromMidTurn", () => {
  it("prefers the final reply as a result", () => {
    expect(botMessageOutcomeFromMidTurn("All set.", ["Checking calendars…"])).toEqual({
      text: "All set.",
      intent: "result",
    });
  });

  it("returns mid-turn progress as status when there is no final reply", () => {
    expect(
      botMessageOutcomeFromMidTurn("", ["Checking calendars…", "Found three free slots."]),
    ).toEqual({
      text: "Checking calendars…\n\nFound three free slots.",
      intent: "status",
    });
  });

  it("returns null when nothing was posted", () => {
    expect(botMessageOutcomeFromMidTurn("  ", [])).toBeNull();
  });
});

describe("userProgressClientNonce", () => {
  it("tags mid-turn progress messages for reconciler detection", () => {
    const nonce = userProgressClientNonce("run-1", 0);
    expect(nonce.startsWith("user-progress:run-1:0:")).toBe(true);
    expect(isUserProgressClientNonce(nonce)).toBe(true);
    expect(userProgressClientNonce("run-1", 0)).not.toBe(nonce);
    expect(isUserProgressClientNonce(null)).toBe(false);
    expect(isUserProgressClientNonce("other")).toBe(false);
  });
});

describe("assistantTurnSeparator", () => {
  it("adds a paragraph break between turns that would run together", () => {
    expect(
      assistantTurnSeparator("posted at https://example.com/drafts/42", "Nothing changed."),
    ).toBe("\n\n");
    expect(assistantTurnSeparator("Nothing changed.", "NO_RESPONSE")).toBe("\n\n");
  });

  it("adds nothing when there is no earlier text or a side has whitespace", () => {
    expect(assistantTurnSeparator("", "Hello.")).toBe("");
    expect(assistantTurnSeparator("Done.", "")).toBe("");
    expect(assistantTurnSeparator("Done.\n", "Next.")).toBe("");
    expect(assistantTurnSeparator("Done.", " Next.")).toBe("");
  });
});

describe("narrationStatusLine", () => {
  it("makes one short line of a note", () => {
    expect(narrationStatusLine("  Checking\nthe   totals.  ")).toBe("Checking the totals.");
    const line = narrationStatusLine("x".repeat(NARRATION_STATUS_MAX_LENGTH + 5));
    expect(line).toBe(`${"x".repeat(NARRATION_STATUS_MAX_LENGTH)}…`);
  });
});

describe("midTaskMessagePrompt", () => {
  it("prioritizes new instructions and asks to switch route and answer right away when message_user is on", () => {
    const text = "Still working?";
    const prompt = midTaskMessagePrompt(text, true);
    expect(prompt).toBe(
      "Still working?\n\nThe person sent this while you were working. It is the newest instruction and takes priority. First say in one short sentence that you are switching and what to; then, if it replaces what you were doing, drop the earlier plan and do the new thing, and if it only adds to it, keep both. If it asks something, answer it right away with message_user before anything else.",
    );
    expect(prompt.startsWith(text)).toBe(true);
    expect(prompt).toContain("newest instruction");
  });

  it("prioritizes new instructions and drops earlier plan when message_user is off", () => {
    const text = "Still working?";
    const prompt = midTaskMessagePrompt(text, false);
    expect(prompt).toBe(
      "Still working?\n\nThe person sent this while you were working. It is the newest instruction and takes priority. If it replaces what you were doing, drop the earlier plan and do the new thing; if it only adds to it, keep both.",
    );
    expect(prompt.startsWith(text)).toBe(true);
    expect(prompt).toContain("newest instruction");
  });
});
