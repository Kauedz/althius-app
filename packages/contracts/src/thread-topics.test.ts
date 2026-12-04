import { describe, expect, it } from "vitest";
import {
  BranchTopicInput,
  branchSourceTitle,
  branchTopicTitle,
  fitTopicTitle,
  RenameTopicInput,
  TOPIC_LIMITS,
  topicTitle,
  topicTitleFromText,
} from "./thread-topics.js";

describe("topic titles (OpenBot agent-thread rules)", () => {
  it("cuts a long title to the limit with an ellipsis", () => {
    expect(fitTopicTitle("a".repeat(TOPIC_LIMITS.title))).toBe("a".repeat(120));
    const cut = fitTopicTitle("b".repeat(200));
    expect(cut).toHaveLength(120);
    expect(cut.endsWith("…")).toBe(true);
  });

  it("takes the first non-empty line of the first message", () => {
    expect(topicTitleFromText("\n   \n  Prospectar SaaS em SP  \nsegunda linha")).toBe(
      "Prospectar SaaS em SP",
    );
    expect(topicTitleFromText("   \n\n")).toBe("");
  });

  it("accepts a trimmed one-line title and refuses control characters", () => {
    expect(topicTitle("  Pipeline Q3 ")).toBe("Pipeline Q3");
    expect(topicTitle("")).toBeNull();
    expect(topicTitle("a\u0000b")).toBeNull();
    expect(topicTitle("x".repeat(121))).toBeNull();
    expect(topicTitle(42)).toBeNull();
  });

  it("numbers branches after the highest number already used", () => {
    expect(branchTopicTitle("Leads", [])).toBe("Leads #2");
    expect(branchTopicTitle("Leads", ["Leads #2", "Leads #7", "Leads #x", "Outro #9"])).toBe(
      "Leads #8",
    );
    const long = "t".repeat(130);
    const title = branchTopicTitle(long, []);
    expect(title.length).toBeLessThanOrEqual(TOPIC_LIMITS.title);
    expect(title.endsWith("… #2")).toBe(true);
  });

  it("branches a branch from its root title unless the person renamed it", () => {
    expect(branchSourceTitle({ title: "Leads #3", titleSource: "auto", branched: true })).toBe(
      "Leads",
    );
    expect(branchSourceTitle({ title: "Leads #3", titleSource: "user", branched: true })).toBe(
      "Leads #3",
    );
    expect(branchSourceTitle({ title: "Leads #3", titleSource: "auto", branched: false })).toBe(
      "Leads #3",
    );
  });

  it("validates rename and branch inputs", () => {
    expect(RenameTopicInput.safeParse({ botId: "b", topicId: "t", title: "  " }).success).toBe(
      false,
    );
    expect(RenameTopicInput.parse({ botId: "b", topicId: "t", title: " Novo " }).title).toBe(
      "Novo",
    );
    expect(
      BranchTopicInput.safeParse({ botId: "b", topicId: null, messageId: "m", requestId: "r" })
        .success,
    ).toBe(true);
  });
});
