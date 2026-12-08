// Shared esbuild plugin for server bundles. Used by scripts/build-server.mjs and by
// tests that assert on bundle output, so the two cannot drift apart.
import { builtinModules } from "node:module";
import path from "node:path";

const builtins = new Set(builtinModules);

/**
 * Workspace packages ship TypeScript source, so they are bundled in. Everything from
 * node_modules stays external, but a bare specifier only resolves from the package that
 * declares it (pnpm keeps dependencies strict), not from dist/. Each one is therefore
 * rewritten to the relative path of the file it resolves to from its importer.
 */
export function externalNodeModulesPlugin(outfile) {
  return {
    name: "external-node-modules",
    setup(builder) {
      builder.onResolve({ filter: /^[^./]/ }, async (args) => {
        if (args.pluginData?.inner) return undefined;
        if (args.path.startsWith("node:") || builtins.has(args.path)) {
          return { path: args.path, external: true };
        }
        if (args.path.startsWith("@althius/") || args.path.startsWith("@openbot/")) {
          return undefined;
        }
        const resolved = await builder.resolve(args.path, {
          kind: args.kind,
          resolveDir: args.resolveDir,
          importer: args.importer,
          pluginData: { inner: true },
        });
        if (resolved.errors.length > 0) return { errors: resolved.errors };
        let relative = path.relative(path.dirname(outfile), resolved.path);
        if (!relative.startsWith(".")) relative = `./${relative}`;
        return { path: relative.split(path.sep).join("/"), external: true };
      });
    },
  };
}
