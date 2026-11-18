import { describe, expect, it } from "vitest";
import { validatePublishedBundle } from "./node/published-pages.js";
import {
  assertSafePublishedAppsOrigin,
  LIVE_MIN_MS,
  MAX_PUBLISHED_FILES,
  MAX_PUBLISHED_TOTAL_BYTES,
  PUBLISHED_PAGE_CSP,
  publishedPagePublicUrl,
} from "./published-pages.js";

describe("published-pages core validation", () => {
  it("accepts a valid static bundle with index.html and computes deterministic contentHash", () => {
    const a = validatePublishedBundle(
      [
        { path: "styles.css", bytes: Buffer.from("body { color: #111; }") },
        { path: "index.html", bytes: Buffer.from("<!doctype html><h1>Hello</h1>") },
      ],
      [],
    );
    const b = validatePublishedBundle(
      [
        { path: "./index.html", bytes: Buffer.from("<!doctype html><h1>Hello</h1>") },
        { path: "styles.css", bytes: Buffer.from("body { color: #111; }") },
      ],
      [],
    );
    expect(a.contentHash).toBe(b.contentHash);
    expect(a.fileCount).toBe(2);
    expect(a.files.map((f) => f.path)).toEqual(["index.html", "styles.css"]);
    expect(LIVE_MIN_MS).toBe(60_000);
    expect(PUBLISHED_PAGE_CSP).toBe("sandbox allow-scripts");
    expect(PUBLISHED_PAGE_CSP).not.toContain("allow-same-origin");
  });

  it("rejects missing index.html, path traversal, executables, and oversized bundles", () => {
    expect(() =>
      validatePublishedBundle([{ path: "about.html", bytes: Buffer.from("<p>hi</p>") }], []),
    ).toThrow(/index\.html/i);

    expect(() =>
      validatePublishedBundle(
        [
          { path: "index.html", bytes: Buffer.from("<p>hi</p>") },
          { path: "../secret.txt", bytes: Buffer.from("x") },
        ],
        [],
      ),
    ).toThrow(/path/i);

    expect(() =>
      validatePublishedBundle(
        [
          { path: "index.html", bytes: Buffer.from("<p>hi</p>") },
          { path: "shell.php", bytes: Buffer.from("<?php echo 1;") },
        ],
        [],
      ),
    ).toThrow(/unsupported file type/i);

    const tooMany = [
      { path: "index.html", bytes: Buffer.from("<h1>ok</h1>") },
      ...Array.from({ length: MAX_PUBLISHED_FILES }, (_, i) => ({
        path: `a-${i}.txt`,
        bytes: Buffer.from("x"),
      })),
    ];
    expect(() => validatePublishedBundle(tooMany, [])).toThrow(/file count/i);

    expect(() =>
      validatePublishedBundle(
        [{ path: "index.html", bytes: new Uint8Array(MAX_PUBLISHED_TOTAL_BYTES + 1).fill(65) }],
        [],
      ),
    ).toThrow(/size limit/i);
  });

  it("refuses bundles that contain a known secret or literal credential pattern", () => {
    expect(() =>
      validatePublishedBundle(
        [
          {
            path: "index.html",
            bytes: Buffer.from("<script>const k='tok-super-secret-value';</script>"),
          },
        ],
        ["tok-super-secret-value"],
      ),
    ).toThrow(/secret/i);

    expect(() =>
      validatePublishedBundle(
        [
          { path: "app.js", bytes: Buffer.from("const gh = 'ghp_1234567890abcdefghij123456';") },
          { path: "index.html", bytes: Buffer.from("<script src=app.js></script>") },
        ],
        [],
      ),
    ).toThrow(/secret/i);
  });

  it("refuses same-origin PUBLISHED_APPS_ORIGIN when sandbox CSP is disabled (E8)", () => {
    expect(() =>
      assertSafePublishedAppsOrigin({
        publishedAppsOrigin: "https://app.example.com",
        webOrigin: "https://app.example.com",
        sandboxCspActive: false,
      }),
    ).toThrow(/same origin/i);

    expect(() =>
      assertSafePublishedAppsOrigin({
        publishedAppsOrigin: "https://app.example.com",
        webOrigin: "https://app.example.com",
        sandboxCspActive: true,
      }),
    ).not.toThrow();

    expect(() =>
      assertSafePublishedAppsOrigin({
        publishedAppsOrigin: "https://pages.example.com",
        webOrigin: "https://app.example.com",
        sandboxCspActive: false,
      }),
    ).not.toThrow();

    expect(
      publishedPagePublicUrl({
        slug: "abc123def4567890",
        apiUrl: "https://app.example.com/",
      }),
    ).toBe("https://app.example.com/api/p/abc123def4567890");
    expect(
      publishedPagePublicUrl({
        slug: "abc123def4567890",
        apiUrl: "https://app.example.com",
        publishedAppsOrigin: "https://pages.example.com/",
      }),
    ).toBe("https://pages.example.com/api/p/abc123def4567890");
  });
});
