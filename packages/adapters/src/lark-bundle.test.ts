import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { expect, it } from "vitest";
import { externalNodeModulesPlugin } from "../../../scripts/esbuild-server-plugin.mjs";

it("keeps the Lark SDK dynamic in a production server bundle", async () => {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const outfile = path.join(root, "apps/api/dist/index.js");
  // Use the production server-bundle plugin itself, so the assertion covers the
  // real build instead of a copy of it.
  const result = await build({
    entryPoints: [path.join(root, "packages/adapters/src/messaging-platforms.ts")],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    sourcemap: true,
    conditions: ["node"],
    logLevel: "warning",
    write: false,
    plugins: [externalNodeModulesPlugin(outfile)],
  });
  const output = result.outputFiles.find((file) => file.path === outfile)!.text;
  expect(output).not.toMatch(
    /\bimport\s+(?:[^;]*?\sfrom\s*)?["'][^"']*@larksuiteoapi\/node-sdk[^"']*["']/,
  );
  expect(output).toMatch(/\bimport\(["'][^"']*@larksuiteoapi\/node-sdk[^"']*["']\)/);
});
