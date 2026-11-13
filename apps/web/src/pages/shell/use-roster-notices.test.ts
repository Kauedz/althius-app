import { describe, expect, it } from "vitest";
import { rosterNoticeKind } from "./use-roster-notices";

describe("rosterNoticeKind", () => {
  it("is news when a working bot finishes, fails or waits for an answer", () => {
    expect(rosterNoticeKind("running", "idle")).toBe("done");
    expect(rosterNoticeKind("queued", "completed")).toBe("done");
    expect(rosterNoticeKind("running", "failed")).toBe("failed");
    expect(rosterNoticeKind("running", "waiting_input")).toBe("waiting");
    expect(rosterNoticeKind("idle", "waiting_input")).toBe("waiting");
  });

  it("is nothing while it is still working, unchanged, or was not seen before", () => {
    expect(rosterNoticeKind("queued", "running")).toBeNull();
    expect(rosterNoticeKind("running", "running")).toBeNull();
    expect(rosterNoticeKind(undefined, "idle")).toBeNull();
    expect(rosterNoticeKind("idle", "idle")).toBeNull();
    expect(rosterNoticeKind("waiting_input", "idle")).toBeNull();
  });
});
