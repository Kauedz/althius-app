import { describe, expect, it } from "vitest";
import { isVaultPath, withVaultPath } from "./memory-vault.js";

describe("memory vault paths", () => {
  it("knows which documents are in the vault", () => {
    expect(isVaultPath("vault/offer.md")).toBe(true);
    expect(isVaultPath("offer.md")).toBe(false);
    expect(isVaultPath("notes/vault/offer.md")).toBe(false);
    expect(isVaultPath("vaults.md")).toBe(false);
  });

  it("moves a document into the vault and back out, keeping its folders", () => {
    expect(withVaultPath("offer.md", true)).toBe("vault/offer.md");
    expect(withVaultPath("notes/icp.md", true)).toBe("vault/notes/icp.md");
    expect(withVaultPath("vault/notes/icp.md", false)).toBe("notes/icp.md");
  });

  it("leaves a path alone when it is already where it should be", () => {
    expect(withVaultPath("vault/offer.md", true)).toBe("vault/offer.md");
    expect(withVaultPath("offer.md", false)).toBe("offer.md");
  });
});
