/**
 * Free, zero-search-engine Layer 1 digital-presence enrichment sweeps:
 *
 *   # 1) Extract Instagram/Facebook/LinkedIn from homepages of already-enriched websites:
 *   node dist/cli/enrich-digital-presence.js --mode website-socials --concurrency 16 --state-file /tmp/socials.json
 *
 *   # 2) Sweep all Receita corporate email domains (across all 27M companies), validate live homepages,
 *   #    extract social links + CNPJ confirmation, and persist only verified live matches:
 *   node dist/cli/enrich-digital-presence.js --mode email-domains --concurrency 24 --state-file /tmp/domains.json
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { backfillWebsiteSocials, sweepReceitaEmailDomains } from "@althius/adapters";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import { createDb } from "@althius/db";

loadRootEnv();

const { values } = parseArgs({
  options: {
    mode: { type: "string", default: "website-socials" },
    concurrency: { type: "string", default: "16" },
    limit: { type: "string" },
    "page-size": { type: "string" },
    "after-cnpj": { type: "string" },
    "after-domain": { type: "string" },
    "after-root": { type: "string" },
    "state-file": { type: "string" },
    "dry-run": { type: "boolean", default: false },
  },
  allowPositionals: false,
});

const mode = values.mode;
if (mode !== "website-socials" && mode !== "email-domains") {
  throw new Error('--mode must be "website-socials" or "email-domains"');
}

const concurrency = Number(values.concurrency);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64) {
  throw new Error("--concurrency must be an integer between 1 and 64");
}

const limit = values.limit !== undefined ? Number(values.limit) : undefined;
if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
  throw new Error("--limit must be a positive integer");
}

const pageSize = values["page-size"] !== undefined ? Number(values["page-size"]) : undefined;
if (pageSize !== undefined && (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 2000)) {
  throw new Error("--page-size must be an integer between 1 and 2000");
}

const stateFile = values["state-file"];
type SavedState = {
  afterCnpj?: string;
  afterDomain?: string;
  afterRoot?: string;
};
const saved: SavedState =
  stateFile && existsSync(stateFile)
    ? (JSON.parse(readFileSync(stateFile, "utf8")) as SavedState)
    : {};

const writeState = (next: SavedState) => {
  if (!stateFile) return;
  writeFileSync(stateFile, `${JSON.stringify(next, null, 2)}\n`, "utf8");
};

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const { prisma, pool } = createDb(url);
try {
  const dryRun = values["dry-run"];
  if (mode === "website-socials") {
    const stats = await backfillWebsiteSocials({
      prisma,
      afterCnpj: values["after-cnpj"] ?? saved.afterCnpj,
      limit,
      pageSize,
      concurrency,
      dryRun,
      onPage: (progress) => {
        writeState({ afterCnpj: progress.lastCnpj });
        process.stdout.write(
          `[website-socials${dryRun ? " dry-run" : ""}] scanned=${progress.scanned} fetched=${progress.fetched} updated=${progress.updated} ig=${progress.instagramAdded} fb=${progress.facebookAdded} li=${progress.linkedinAdded} cursor=${progress.lastCnpj}\n`,
        );
      },
    });
    process.stdout.write(`DONE website-socials: ${JSON.stringify(stats)}\n`);
  } else {
    const stats = await sweepReceitaEmailDomains({
      prisma,
      afterDomain: values["after-domain"] ?? saved.afterDomain,
      afterRoot: values["after-root"] ?? saved.afterRoot,
      limitDomains: limit,
      pageSize,
      concurrency,
      dryRun,
      onPage: (progress) => {
        writeState({ afterDomain: progress.afterDomain, afterRoot: progress.afterRoot });
        process.stdout.write(
          `[email-domains${dryRun ? " dry-run" : ""}] rows=${progress.rowsScanned} domains=${progress.domainsChecked} live=${progress.domainsLive} upserted=${progress.companiesUpserted} cnpjVerified=${progress.cnpjVerified} ig=${progress.instagramAdded} fb=${progress.facebookAdded} li=${progress.linkedinAdded} sharedSkipped=${progress.domainsSkippedShared} cursor=${progress.afterDomain}/${progress.afterRoot}\n`,
        );
      },
    });
    process.stdout.write(`DONE email-domains: ${JSON.stringify(stats)}\n`);
  }
} finally {
  await prisma.$disconnect();
  await pool.end();
}
