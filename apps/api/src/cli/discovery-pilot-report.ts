import { parseArgs } from "node:util";
import { loadRootEnv } from "@althius/core/node/load-root-env";
import { createDb, runAsSystem, summarizePilotMetrics } from "@althius/db";

loadRootEnv();

const { values } = parseArgs({
  options: {
    "round-id": { type: "string" },
    signal: { type: "string" },
    "space-id": { type: "string" },
    days: { type: "string", default: "30" },
  },
  allowPositionals: true,
});

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const days = Math.max(1, Number(values.days ?? "30") || 30);
const since = new Date(Date.now() - days * 24 * 3_600_000);
const { prisma, pool } = createDb(url);

async function main() {
  const summary = await runAsSystem("discovery-pilot-report", () =>
    summarizePilotMetrics(prisma, {
      ...(values["round-id"] ? { roundId: values["round-id"] } : {}),
      ...(values.signal ? { signal: values.signal } : {}),
      ...(values["space-id"] ? { spaceId: values["space-id"] } : {}),
      since,
    }),
  );

  const pct = (num: number, den: number) =>
    den > 0 ? `${((num / den) * 100).toFixed(1)}%` : "0.0%";
  const brlSpent = summary.providerCostBrlMicros / 1_000_000;
  const usdScraped = summary.scrapeCostMicros / 1_000_000;

  const lines = [
    "=== Discovery Pilot Metrics ===",
    `Window: last ${days}d${values.signal ? ` | signal=${values.signal}` : ""}${values["round-id"] ? ` | round=${values["round-id"]}` : ""}`,
    `Funnel: events=${summary.totalEvents} | withDomain=${summary.withDomain} (${pct(summary.withDomain, summary.totalEvents)}) | withCnpj=${summary.withCnpj} (${pct(summary.withCnpj, summary.totalEvents)}) | high=${summary.highConfidence} (${pct(summary.highConfidence, summary.totalEvents)}; ${pct(summary.highConfidence, summary.withDomain)} of domain) | medium=${summary.mediumConfidence} | low=${summary.lowConfidence} | passedFilter=${summary.passedFilter} | delivered=${summary.delivered} | fromCache=${summary.fromCache} | conflicts=${summary.conflicts}`,
    `By Layer: ${JSON.stringify(summary.byLayer)}`,
    `By Domain Origin: ${JSON.stringify(summary.byDomainOrigin)}`,
    `By Left Reason: ${JSON.stringify(summary.byLeftReason)}`,
    `By Signal: ${JSON.stringify(summary.bySignal)}`,
    `Costs: providerBrl=R$ ${brlSpent.toFixed(4)} | scrapeEstUsd=$ ${usdScraped.toFixed(4)} | brlPerDelivered=${summary.delivered > 0 ? `R$ ${(brlSpent / summary.delivered).toFixed(4)}` : "n/a"}`,
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
}

main()
  .catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
