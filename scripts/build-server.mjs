#!/usr/bin/env node
// Bundle a server entrypoint into plain JavaScript so production boots skip compiling
// TypeScript. Usage: build-server.mjs src/index.ts [src/cli/other.ts ...] -> dist/*.js
import path from "node:path";
import { build } from "esbuild";
import { externalNodeModulesPlugin } from "./esbuild-server-plugin.mjs";

const entries = process.argv.slice(2);

for (const entry of entries) {
  const outfile = path.resolve("dist", path.relative("src", entry).replace(/\.ts$/, ".js"));
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    sourcemap: true,
    // No "module" condition: resolve externals the way Node will.
    conditions: ["node"],
    logLevel: "warning",
    plugins: [externalNodeModulesPlugin(outfile)],
  });
}
