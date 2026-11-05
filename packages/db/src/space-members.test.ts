import { describe, expect, it } from "vitest";
import { hasManageRole, isOwnerRole, rolesOf } from "./space-members.js";

describe("space member roles", () => {
  it("parses comma-separated Better Auth roles", () => {
    expect(rolesOf("owner")).toEqual(["owner"]);
    expect(rolesOf("admin,member")).toEqual(["admin", "member"]);
  });

  it("treats owner and admin as managers", () => {
    expect(hasManageRole("owner")).toBe(true);
    expect(hasManageRole("admin")).toBe(true);
    expect(hasManageRole("member")).toBe(false);
    expect(hasManageRole("admin,member")).toBe(true);
  });

  it("detects owners", () => {
    expect(isOwnerRole("owner")).toBe(true);
    expect(isOwnerRole("member")).toBe(false);
  });
});
