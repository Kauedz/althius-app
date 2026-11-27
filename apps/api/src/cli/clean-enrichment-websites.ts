/**
 * Maintains the free company_enrichments digital-presence queue outside deploy migrations:
 * - Clears legacy <= 0.45 blind fallback websites while preserving valid social links.
 * - Optionally reprioritizes pending rows (EPP/Demais + corporate Receita emailDomain first).
 * - Optionally reconciles weekly enrichment segments.
 *
 *   node dist/cli/clean-enrichment-websites.js --dry-run
 *   node dist/cli/clean-enrichment-websites.js --reprioritize
 *   node dist/cli/clean-enrichment-websites.js --reprioritize --reconcile-segments
 */
import { parseArgs } from "node:util";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import {
  cleanLowConfidenceEnrichmentWebsites,
  createDb,
  reconcileEnrichmentSegments,
  reprioritizePendingEnrichments,
} from "@althius/db";

loadRootEnv();

const { values } = parseArgs({
  options: {
    "dry-run": { type: "boolean", default: false },
    "max-confidence": { type: "string", default: "0.45" },
    reprioritize: { type: "boolean", default: false },
    "reconcile-segments": { type: "boolean", default: false },
  },
  allowPositionals: false,
});

const maxConfidence = Number(values["max-confidence"]);
if (!Number.isFinite(maxConfidence) || maxConfidence <= 0 || maxConfidence > 1) {
  throw new Error("--max-confidence must be a number between 0 and 1");
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const { prisma, pool } = createDb(url);
try {
  const dryRun = values["dry-run"];
  const cleaned = await cleanLowConfidenceEnrichmentWebsites(prisma, { maxConfidence, dryRun });
  process.stdout.write(
    `company_enrichments fallback websites (<= ${maxConfidence})${dryRun ? " [dry-run]" : ""}: ${cleaned.matched} matched, ${cleaned.cleaned} cleared\n`,
  );

  if (values.reprioritize && !dryRun) {
    const reprioritized = await reprioritizePendingEnrichments(prisma);
    process.stdout.write(`company_enrichments pending rows reprioritized: ${reprioritized}\n`);
  }

  if (values["reconcile-segments"] && !dryRun) {
    const segments = await reconcileEnrichmentSegments(prisma);
    process.stdout.write(
      `enrichment_segments reconciled: enabled=${segments.enabledSegment ?? "none"}, enqueued=${JSON.stringify(segments.enqueuedSegments)}\n`,
    );
  }
} finally {
  await prisma.$disconnect();
  await pool.end();
}
