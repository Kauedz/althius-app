import { describe, expect, it } from "vitest";
import {
  actOrAskRule,
  DEFAULT_RESPONSE_STYLE,
  parseResponseStyle,
  responseStyleOpening,
  steeringNote,
  stylePlanRule,
} from "./agent-conduct.js";

describe("agent conduct", () => {
  it("defaults to the natural style and ignores unknown values", () => {
    expect(DEFAULT_RESPONSE_STYLE).toBe("natural");
    expect(parseResponseStyle("concise")).toBe("concise");
    expect(parseResponseStyle("loud")).toBe("natural");
    expect(parseResponseStyle(undefined)).toBe("natural");
  });

  it("asks for one understanding line before tools only in the natural style", () => {
    expect(responseStyleOpening("natural")).toContain("write one line before the first tool call");
    expect(responseStyleOpening("natural")).toContain("except in a routine run");
    expect(responseStyleOpening("concise")).not.toContain("before the first tool call");
  });

  it("offers the plan rule only with plan_set", () => {
    expect(stylePlanRule("natural", false)).toBeUndefined();
    expect(stylePlanRule("natural", true)).toContain("todo to doing to done");
    expect(stylePlanRule("concise", true)).toContain("mark each step done");
  });

  it("names ask_user only when it is offered", () => {
    expect(actOrAskRule(true)).toContain("call ask_user");
    expect(actOrAskRule(false)).not.toContain("ask_user");
    expect(actOrAskRule(false)).toContain("Ask before you delete data you did not create");
  });

  it("keeps the work going when the person adds to it mid-turn", () => {
    const note = steeringNote(true);
    expect(note).toContain("does not cancel it");
    expect(note).toContain("do not start it again");
    expect(note).toContain("message_user");
    expect(steeringNote(false)).not.toContain("message_user");
  });
});
