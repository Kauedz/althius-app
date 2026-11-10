import { describe, expect, it } from "vitest";
import { spaceInviteAcceptUrl } from "./spaces.js";

describe("spaceInviteAcceptUrl", () => {
  it("builds the accept URL from web origin and invitation id", () => {
    expect(spaceInviteAcceptUrl("https://app.exemplo.com", "inv_1")).toBe(
      "https://app.exemplo.com/invite/inv_1",
    );
  });

  it("handles trailing slash in origin without duplicating slashes", () => {
    expect(spaceInviteAcceptUrl("https://app.exemplo.com/", "inv_1")).toBe(
      "https://app.exemplo.com/invite/inv_1",
    );
  });
});
