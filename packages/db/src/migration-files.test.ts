import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const migrations = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../prisma/migrations",
);

describe("the migration files", () => {
  it("hold only SQL, never the banner a tool printed while the file was being written", () => {
    // A migration made with `prisma migrate diff > file` picked up dotenv's startup line once, and the database refused it.
    const offenders = readdirSync(migrations, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => {
        const file = path.join(migrations, entry.name, "migration.sql");
        let text: string;
        try {
          text = readFileSync(file, "utf8");
        } catch {
          return [];
        }
        return text.split("\n").some((line) => /^\s*(◇|injected env|\[dotenv)/i.test(line))
          ? [entry.name]
          : [];
      });
    expect(offenders).toEqual([]);
  });
});
