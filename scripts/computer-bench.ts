import path from "node:path";
import {
  formatBenchmarkTable,
  parseBenchmarkArgs,
  runComputerBenchmark,
} from "../packages/adapters/src/computer-bench.js";

async function main() {
  const options = parseBenchmarkArgs(process.argv.slice(2));
  const report = await runComputerBenchmark(options, {
    outputDir: path.resolve(".scratch", "openmausbot"),
  });
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatBenchmarkTable(report));
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
