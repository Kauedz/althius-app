import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AdapterContext, ComputerRef, SandboxProvider } from "@althius/adapter-kit";
import { FakeSandboxProvider } from "./fake-sandbox.js";
import { createSandboxProvider } from "./sandbox-factory.js";

export type BenchmarkProviderName = "docker" | "fake" | "boat" | "e2b";

export interface BenchmarkCliOptions {
  provider: BenchmarkProviderName;
  confirmCost: boolean;
  cycles: number;
  timeoutMs: number;
  json: boolean;
}

export interface StepLatencyStats {
  count: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

export interface ComputerBenchmarkReport {
  provider: BenchmarkProviderName;
  cycles: number;
  actionsPerCall: number;
  roundtripsPerStep: number;
  avgFrameBytes: number;
  steps: {
    cold_start: StepLatencyStats;
    observe: StepLatencyStats;
    act_total: StepLatencyStats;
  };
  recordedAt: string;
}

const DEFAULT_CYCLES = 20;
const MAX_CYCLES = 200;
const DEFAULT_TIMEOUT_MS = 10 * 60_000;
const PAID_PROVIDERS = new Set<BenchmarkProviderName>(["boat", "e2b"]);

function isSupportedProvider(value: string): value is BenchmarkProviderName {
  return value === "docker" || value === "fake" || value === "boat" || value === "e2b";
}

function nextArg(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

export function parseBenchmarkArgs(argv: readonly string[]): BenchmarkCliOptions {
  let provider: BenchmarkProviderName = "fake";
  let confirmCost = false;
  let cycles = DEFAULT_CYCLES;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--provider") {
      const candidate = nextArg(argv, i, "--provider");
      if (!isSupportedProvider(candidate)) {
        throw new Error(
          `Unsupported provider "${candidate}". Expected one of: docker, fake, boat, e2b.`,
        );
      }
      provider = candidate;
      i += 1;
    } else if (arg === "--confirm-cost") {
      confirmCost = true;
    } else if (arg === "--cycles") {
      const parsed = Number(nextArg(argv, i, "--cycles"));
      if (!Number.isFinite(parsed) || parsed < 1) {
        throw new Error("--cycles must be a positive integer");
      }
      cycles = Math.min(MAX_CYCLES, Math.floor(parsed));
      i += 1;
    } else if (arg === "--timeout-ms") {
      const parsed = Number(nextArg(argv, i, "--timeout-ms"));
      if (!Number.isFinite(parsed) || parsed < 1000) {
        throw new Error("--timeout-ms must be at least 1000");
      }
      timeoutMs = Math.min(30 * 60_000, Math.floor(parsed));
      i += 1;
    } else if (arg === "--json") {
      json = true;
    }
  }

  if (PAID_PROVIDERS.has(provider) && !confirmCost) {
    throw new Error(
      `Provider "${provider}" incurs remote compute charges. Pass --confirm-cost to run.`,
    );
  }

  return { provider, confirmCost, cycles, timeoutMs, json };
}

export function summarizeStepLatencies(samples: readonly number[]): StepLatencyStats {
  if (samples.length === 0) return { count: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (percentile: number) => {
    const index = Math.min(
      sorted.length - 1,
      Math.max(0, Math.ceil(percentile * sorted.length) - 1),
    );
    return Math.round((sorted[index] ?? 0) * 100) / 100;
  };
  return {
    count: sorted.length,
    p50Ms: at(0.5),
    p95Ms: at(0.95),
    maxMs: Math.round((sorted[sorted.length - 1] ?? 0) * 100) / 100,
  };
}

async function resolveProviderForBench(
  provider: BenchmarkProviderName,
  env: NodeJS.ProcessEnv,
): Promise<SandboxProvider> {
  if (provider === "fake") return new FakeSandboxProvider();
  return createSandboxProvider(provider, {
    supervisorUrl: env.SANDBOX_SUPERVISOR_URL ?? "http://127.0.0.1:7091",
    supervisorToken: env.SANDBOX_SUPERVISOR_TOKEN,
    boatApiKey: env.BOAT_API_KEY,
    boatApiUrl: env.BOAT_API_URL,
    e2bApiKey: env.E2B_API_KEY,
  });
}

export async function runComputerBenchmark(
  options: BenchmarkCliOptions,
  deps?: {
    provider?: SandboxProvider;
    env?: NodeJS.ProcessEnv;
    now?: () => number;
    outputDir?: string;
  },
): Promise<ComputerBenchmarkReport> {
  if (PAID_PROVIDERS.has(options.provider) && !options.confirmCost) {
    throw new Error(
      `Provider "${options.provider}" incurs remote compute charges. Pass --confirm-cost to run.`,
    );
  }

  const now = deps?.now ?? (() => performance.now());
  const env = deps?.env ?? process.env;
  const sandbox = deps?.provider ?? (await resolveProviderForBench(options.provider, env));
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(new Error("Benchmark timeout reached")),
    options.timeoutMs,
  );

  const context: AdapterContext = {
    operationId: `bench-${Date.now()}`,
    traceId: `bench-${Date.now()}`,
    spaceId: "bench-space",
    userId: "bench-user",
    botId: "bench-bot",
    signal: controller.signal,
  };

  const coldStartSamples: number[] = [];
  const observeSamples: number[] = [];
  const actSamples: number[] = [];
  const frameBytesList: number[] = [];
  let computer: ComputerRef | undefined;

  try {
    const startCold = now();
    computer = await sandbox.provision(
      { botId: "bench-bot", homePath: path.join(".scratch", "openmausbot", "bench-home") },
      context,
    );
    await sandbox.prepare(computer, context);
    coldStartSamples.push(Math.max(0, now() - startCold));

    const threeActions = [
      { kind: "pointer" as const, type: "move" as const, x: 320, y: 240 },
      { kind: "pointer" as const, type: "click" as const, x: 320, y: 240, button: "left" as const },
      { kind: "key" as const, key: "Escape" },
    ];

    for (let cycle = 0; cycle < options.cycles; cycle += 1) {
      controller.signal.throwIfAborted();

      const tObs1 = now();
      const obs1 = await sandbox.observe(computer, context);
      observeSamples.push(Math.max(0, now() - tObs1));
      frameBytesList.push(obs1.image.byteLength);

      const tAct = now();
      await sandbox.act(computer, { actions: threeActions, observe: false }, context);
      actSamples.push(Math.max(0, now() - tAct));

      const tObs2 = now();
      const obs2 = await sandbox.observe(computer, context);
      observeSamples.push(Math.max(0, now() - tObs2));
      frameBytesList.push(obs2.image.byteLength);
    }
  } finally {
    clearTimeout(timeout);
    if (computer) {
      await sandbox
        .destroy(computer, { ...context, signal: AbortSignal.timeout(15_000) })
        .catch(() => undefined);
    }
  }

  const avgFrameBytes =
    frameBytesList.length > 0
      ? Math.round(frameBytesList.reduce((acc, val) => acc + val, 0) / frameBytesList.length)
      : 0;
  // Docker batches actions + observe; LinuxDesktop currently uses ensure + N actions + observe.
  const roundtripsPerStep = options.provider === "docker" || options.provider === "fake" ? 1 : 5;

  const report: ComputerBenchmarkReport = {
    provider: options.provider,
    cycles: options.cycles,
    actionsPerCall: 3,
    roundtripsPerStep,
    avgFrameBytes,
    steps: {
      cold_start: summarizeStepLatencies(coldStartSamples),
      observe: summarizeStepLatencies(observeSamples),
      act_total: summarizeStepLatencies(actSamples),
    },
    recordedAt: new Date().toISOString(),
  };

  if (deps?.outputDir) {
    await mkdir(deps.outputDir, { recursive: true });
    const stamp = report.recordedAt.replace(/[:.]/g, "-");
    const target = path.join(deps.outputDir, `bench-${report.provider}-${stamp}.json`);
    await writeFile(target, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }

  return report;
}

export function formatBenchmarkTable(report: ComputerBenchmarkReport): string {
  const rows = [
    `Provider: ${report.provider} | Cycles: ${report.cycles} | Actions/call: ${report.actionsPerCall} | Roundtrips/step: ${report.roundtripsPerStep} | Avg frame bytes: ${report.avgFrameBytes}`,
    "Step         | Count | p50 (ms) | p95 (ms) | Max (ms)",
    "------------ | ----- | -------- | -------- | --------",
    ...(["cold_start", "observe", "act_total"] as const).map((step) => {
      const s = report.steps[step];
      return `${step.padEnd(12)} | ${String(s.count).padEnd(5)} | ${String(s.p50Ms).padEnd(8)} | ${String(s.p95Ms).padEnd(8)} | ${s.maxMs}`;
    }),
  ];
  return rows.join("\n");
}
