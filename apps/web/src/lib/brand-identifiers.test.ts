import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { UI_APPEARANCE_STORAGE_KEY } from "@althius/ui-tokens";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const CODE = new Set([".ts", ".tsx", ".css", ".js", ".html"]);
const SKIPPED_DIRECTORIES = new Set(["node_modules", "locales", "generated"]);

function* sourceFiles(directory: string): Generator<string> {
  for (const name of readdirSync(join(root, directory))) {
    const path = join(directory, name);
    if (statSync(join(root, path)).isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(name)) yield* sourceFiles(path);
    } else if (CODE.has(extname(name)) && !/\.test\.tsx?$/.test(name)) {
      yield path;
    }
  }
}

function findings(directories: string[], pattern: RegExp, kept?: RegExp) {
  return directories.flatMap((directory) =>
    [...sourceFiles(directory)].flatMap((file) =>
      readFileSync(join(root, file), "utf8")
        .split("\n")
        .flatMap((line, index) =>
          pattern.test(kept ? line.replace(kept, "") : line)
            ? [`${file}:${index + 1}: ${line.trim().slice(0, 100)}`]
            : [],
        ),
    ),
  );
}

// Everything here shows up in the browser's Inspect Element: classes, animation names, data
// attributes, storage keys, and option values.
describe("browser-visible names", () => {
  it("leaves no rakazo name that the browser shows", () => {
    // Kept on purpose: the mention link scheme is stored in messages, `rakazo-shared` and the
    // `rakazo-<space>` default are ids in an external memory service, and `rakazo-desktop` is a
    // vendor SDK session label.
    const kept = /rakazo-(mention|shared|desktop)\b|rakazo-<space>/g;
    expect(
      findings(
        [
          "apps/web/src",
          "apps/web/public",
          "packages/ui-web/src",
          "packages/chat-ui/src",
          "packages/ui-tokens/src",
        ],
        /rakazo-|data-rakazo|x-rakazo|["'`]rakazo\.|__rakazo|rakazo_probe/,
        kept,
      ),
    ).toEqual([]);
  });

  it("names the request headers and probe parameter that the client and server share", () => {
    expect(
      findings(
        ["apps/api/src", "packages/auth/src", "packages/contracts/src", "packages/core/src"],
        /x-rakazo-(space-id|client-build|build|client-ip)\b|rakazo_probe/,
      ),
    ).toEqual([]);
  });

  it("keeps the stored appearance key under the new name", () => {
    expect(UI_APPEARANCE_STORAGE_KEY).toBe("althius.uiAppearance");
    expect(readFileSync(join(root, "apps/web/public/theme.js"), "utf8")).toContain(
      `"${UI_APPEARANCE_STORAGE_KEY}"`,
    );
  });
});
