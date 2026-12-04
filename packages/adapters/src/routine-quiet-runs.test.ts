import type { MessageBlock } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import {
  isNoUpdateAnswer,
  mayBecomeNoUpdateAnswer,
  ROUTINE_NO_UPDATE_MARKER,
  settleQuietRoutineReply,
} from "./routine-quiet-runs.js";

const text = (value: string): MessageBlock => ({ kind: "text", text: value });

describe("routine quiet runs", () => {
  it("reads the markers and NO_RESPONSE as a no-update answer", () => {
    expect(isNoUpdateAnswer(ROUTINE_NO_UPDATE_MARKER)).toBe(true);
    expect(isNoUpdateAnswer("  [silent] ")).toBe(true);
    expect(isNoUpdateAnswer("[SILENT]")).toBe(true);
    expect(isNoUpdateAnswer("NO_RESPONSE")).toBe(true);
    expect(isNoUpdateAnswer("[[no-update]]NO_RESPONSE")).toBe(true);
    expect(isNoUpdateAnswer("")).toBe(false);
    expect(isNoUpdateAnswer("Nothing new today [[no-update]]")).toBe(false);
  });

  it("holds back streaming text that may still become a marker", () => {
    expect(mayBecomeNoUpdateAnswer("[[no-")).toBe(true);
    expect(mayBecomeNoUpdateAnswer("[sil")).toBe(true);
    expect(mayBecomeNoUpdateAnswer("NO_RES")).toBe(true);
    expect(mayBecomeNoUpdateAnswer("Hoje")).toBe(false);
  });

  it("goes quiet when the tool was called, whatever prose the model wrote", () => {
    const settled = settleQuietRoutineReply(
      "Checked the 12 accounts, nothing changed.",
      [
        { kind: "steps", steps: [] } as unknown as MessageBlock,
        text("Checked the 12 accounts, nothing changed."),
      ],
      true,
    );
    expect(settled.quiet).toBe(true);
    expect(settled.assembled).toBe("");
    expect(settled.blocks.map((block) => block.kind)).toEqual(["steps"]);
  });

  it("goes quiet on a marker-only answer without the tool", () => {
    const settled = settleQuietRoutineReply("[silent]", [text("[silent]")], false);
    expect(settled).toEqual({ assembled: "", blocks: [], quiet: true });
  });

  it("keeps a real answer when the tool was not called", () => {
    const blocks = [text("2 new hiring signals at Acme.")];
    const settled = settleQuietRoutineReply("2 new hiring signals at Acme.", blocks, false);
    expect(settled).toEqual({ assembled: "2 new hiring signals at Acme.", blocks, quiet: false });
  });

  it("keeps the turn when it also reports a file or a question", () => {
    const file = { kind: "file", name: "report.csv" } as unknown as MessageBlock;
    const settled = settleQuietRoutineReply("[[no-update]]", [file, text("[[no-update]]")], false);
    expect(settled.quiet).toBe(false);
    expect(settled.blocks).toEqual([file]);

    const withProse = settleQuietRoutineReply(
      "Here is the report.",
      [file, text("Here is the report.")],
      true,
    );
    expect(withProse.quiet).toBe(false);
    expect(withProse.blocks).toHaveLength(2);
  });
});
