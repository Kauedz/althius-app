/**
 * Queues every active non-MEI head office for the site/social enrichment worker, whatever its CNAE. Rows that are
 * already queued or enriched are never touched, so it is safe to run again at any time.
 *
 *   node dist/cli/enqueue-enrichment.js                          # first full pass over the base (resumable)
 *   node dist/cli/enqueue-enrichment.js --opened-since-days 45   # monthly top-up of new establishments
 *   node dist/cli/enqueue-enrichment.js --state-file /data/enrichment-state/enqueue.json
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import type { EnqueueMissingCursor } from "@althius/db";
import { createDb, enqueueMissingEnrichments } from "@althius/db";

loadRootEnv();

const { values } = parseArgs({
  options: {
    "batch-size": { type: "string", default: "20000" },
    "opened-since-days": { type: "string" },
    "state-file": { type: "string" },
  },
  allowPositionals: false,
});

const limit = Number(values["batch-size"]);
if (!Number.isInteger(limit) || limit < 100 || limit > 100_000) {
  throw new Error("--batch-size must be an integer between 100 and 100000");
}
const sinceDays = values["opened-since-days"] ? Number(values["opened-since-days"]) : undefined;
if (sinceDays !== undefined && (!Number.isInteger(sinceDays) || sinceDays < 1)) {
  throw new Error("--opened-since-days must be a positive integer");
}
const openedSince =
  sinceDays === undefined
    ? undefined
    : new Date(Date.now() - sinceDays * 86_400_000).toISOString().slice(0, 10);

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const stateFile = values["state-file"];
let after: EnqueueMissingCursor | undefined;
if (stateFile) {
  try {
    after = (JSON.parse(readFileSync(stateFile, "utf8")) as { after?: EnqueueMissingCursor }).after;
  } catch {
    after = undefined;
  }
}

const { prisma, pool } = createDb(url);
try {
  let scanned = 0;
  let queued = 0;
  for (;;) {
    const page = await enqueueMissingEnrichments(prisma, { after, limit, openedSince });
    scanned += page.scanned;
    queued += page.queued;
    process.stdout.write(`[enqueue] scanned=${scanned} queued=${queued}\n`);
    if (!page.next) break;
    after = page.next;
    if (stateFile) {
      mkdirSync(dirname(stateFile), { recursive: true });
      writeFileSync(stateFile, JSON.stringify({ after }));
    }
  }
  if (stateFile) {
    mkdirSync(dirname(stateFile), { recursive: true });
    writeFileSync(stateFile, JSON.stringify({}));
  }
  process.stdout.write(`DONE enqueue-enrichment: scanned=${scanned} queued=${queued}\n`);
} finally {
  await prisma.$disconnect();
  await pool.end();
}
