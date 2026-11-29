/**
 * Rebuilds precomputed map count tables outside deploy migrations so deploy locks stay short and disk growth can be
 * checked one state at a time.
 *
 *   node dist/cli/refresh-map-counts.js                       # rebuild cnpj_map_cnae_counts (all states)
 *   node dist/cli/refresh-map-counts.js --states SP,RJ,MG     # only these states (check disk between runs)
 *   node dist/cli/refresh-map-counts.js --only base           # rebuild cnpj_map_counts (default map counts)
 *   node dist/cli/refresh-map-counts.js --only all            # rebuild both cnpj_map_counts and cnpj_map_cnae_counts
 */
import { parseArgs } from "node:util";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import { createDb, refreshCnpjMapCnaeCounts, refreshCnpjMapCounts } from "@althius/db";

loadRootEnv();

const { values } = parseArgs({
  options: {
    only: { type: "string", default: "cnae" },
    states: { type: "string" },
  },
  allowPositionals: false,
});

const mode = values.only;
if (mode !== "cnae" && mode !== "base" && mode !== "all") {
  throw new Error("--only must be one of: cnae, base, all");
}

const states = values.states
  ?.split(",")
  .map((state) => state.trim().toUpperCase())
  .filter(Boolean);

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const { prisma, pool } = createDb(url);
try {
  const started = Date.now();
  if (mode === "base" || mode === "all") {
    const baseStarted = Date.now();
    const baseRows = await refreshCnpjMapCounts(prisma);
    const seconds = ((Date.now() - baseStarted) / 1000).toFixed(1);
    process.stdout.write(
      `cnpj_map_counts refreshed: ${baseRows.toLocaleString("pt-BR")} rows in ${seconds}s\n`,
    );
  }
  if (mode === "cnae" || mode === "all") {
    const cnaeStarted = Date.now();
    const result = await refreshCnpjMapCnaeCounts(prisma, {
      states,
      log: (message) => process.stdout.write(`${message}\n`),
    });
    const seconds = ((Date.now() - cnaeStarted) / 1000).toFixed(1);
    process.stdout.write(
      `cnpj_map_cnae_counts refreshed: ${result.rows.toLocaleString("pt-BR")} rows across ${result.states} state(s) in ${seconds}s\n`,
    );
  }
  const totalSeconds = ((Date.now() - started) / 1000).toFixed(1);
  process.stdout.write(`map counts refresh finished in ${totalSeconds}s\n`);
} finally {
  await prisma.$disconnect();
  await pool.end();
}
