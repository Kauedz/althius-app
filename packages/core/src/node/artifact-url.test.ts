import { describe, expect, it } from "vitest";
import {
  parseArtifactRef,
  signArtifactDownloadUrl,
  verifyArtifactDownloadToken,
} from "./artifact-url.js";

describe("artifact-url", () => {
  it("extracts artifact ids from artifact:// and attachments/ paths", () => {
    expect(parseArtifactRef("artifact://cmwkki3l9002f07n1z9btb6fu")).toBe(
      "cmwkki3l9002f07n1z9btb6fu",
    );
    expect(parseArtifactRef("attachments/cmwkki3l9002f07n1z9btb6fu.jpg")).toBe(
      "cmwkki3l9002f07n1z9btb6fu",
    );
    expect(parseArtifactRef("./attachments/cmwkki3l9002f07n1z9btb6fu.jpg")).toBe(
      "cmwkki3l9002f07n1z9btb6fu",
    );
    expect(parseArtifactRef("/workspace/attachments/cmwkki3l9002f07n1z9btb6fu.jpg")).toBe(
      "cmwkki3l9002f07n1z9btb6fu",
    );
    expect(
      parseArtifactRef("https://app.example.test/attachments/cmwkki3l9002f07n1z9btb6fu.jpg"),
    ).toBeUndefined();
    expect(parseArtifactRef("attachments/../etc/passwd")).toBeUndefined();
    expect(parseArtifactRef("short")).toBeUndefined();
  });

  it("signs and verifies time-bounded download URLs in constant time", () => {
    const now = 1_700_000_000_000;
    const signed = signArtifactDownloadUrl({
      baseUrl: "https://app.example.test/nested",
      secret: "test-encryption-key-material",
      artifactId: "cmwkki3l9002f07n1z9btb6fu",
      expiresInMs: 60_000,
      now,
    });
    expect(signed).toBeDefined();
    const url = new URL(signed!);
    expect(url.origin).toBe("https://app.example.test");
    expect(url.pathname).toBe("/api/artifacts/cmwkki3l9002f07n1z9btb6fu");
    const exp = url.searchParams.get("exp");
    const sig = url.searchParams.get("sig");

    expect(
      verifyArtifactDownloadToken({
        secret: "test-encryption-key-material",
        artifactId: "cmwkki3l9002f07n1z9btb6fu",
        exp,
        sig,
        now: now + 30_000,
      }),
    ).toBe(true);
    expect(
      verifyArtifactDownloadToken({
        secret: "test-encryption-key-material",
        artifactId: "cmwkki3l9002f07n1z9btb6fu",
        exp,
        sig,
        now: now + 60_001,
      }),
    ).toBe(false);
    expect(
      verifyArtifactDownloadToken({
        secret: "wrong-secret",
        artifactId: "cmwkki3l9002f07n1z9btb6fu",
        exp,
        sig,
        now,
      }),
    ).toBe(false);
    expect(
      verifyArtifactDownloadToken({
        secret: "test-encryption-key-material",
        artifactId: "other-artifact-id",
        exp,
        sig,
        now,
      }),
    ).toBe(false);
  });

  it("binds ?fmt=jpeg into the HMAC signature and caps TTL at 15 minutes", () => {
    const now = 1_700_000_000_000;
    const signed = signArtifactDownloadUrl({
      baseUrl: "https://app.example.test",
      secret: "test-encryption-key-material",
      artifactId: "cmwkki3l9002f07n1z9btb6fu",
      expiresInMs: 60 * 60_000,
      format: "jpeg",
      now,
    });
    expect(signed).toBeDefined();
    const url = new URL(signed!);
    expect(url.searchParams.get("fmt")).toBe("jpeg");
    const exp = url.searchParams.get("exp");
    const sig = url.searchParams.get("sig");
    expect(Number(exp)).toBe(now + 15 * 60_000);

    expect(
      verifyArtifactDownloadToken({
        secret: "test-encryption-key-material",
        artifactId: "cmwkki3l9002f07n1z9btb6fu",
        exp,
        sig,
        fmt: "jpeg",
        now: now + 14 * 60_000,
      }),
    ).toBe(true);
    expect(
      verifyArtifactDownloadToken({
        secret: "test-encryption-key-material",
        artifactId: "cmwkki3l9002f07n1z9btb6fu",
        exp,
        sig,
        now,
      }),
    ).toBe(false);
    expect(
      verifyArtifactDownloadToken({
        secret: "test-encryption-key-material",
        artifactId: "cmwkki3l9002f07n1z9btb6fu",
        exp,
        sig,
        fmt: "webp",
        now,
      }),
    ).toBe(false);

    const unsignedFmt = signArtifactDownloadUrl({
      baseUrl: "https://app.example.test",
      secret: "test-encryption-key-material",
      artifactId: "cmwkki3l9002f07n1z9btb6fu",
      now,
    });
    const plainUrl = new URL(unsignedFmt!);
    expect(
      verifyArtifactDownloadToken({
        secret: "test-encryption-key-material",
        artifactId: "cmwkki3l9002f07n1z9btb6fu",
        exp: plainUrl.searchParams.get("exp"),
        sig: plainUrl.searchParams.get("sig"),
        fmt: "jpeg",
        now,
      }),
    ).toBe(false);
  });
});
