import { createHash } from "node:crypto";
import type {
  AccountImportCounts,
  AccountImportJobState,
  AccountImportPreview,
  ImportAccountsOutput,
  ImportRow,
} from "@althius/contracts";
import type { PrismaClient } from "@althius/db";

const IMPORT_JOB_EFFECT_KIND = "accounts_import_job";

export type AccountImportJobRejected = {
  row: number;
  reason: string;
  source?: string | undefined;
  cnpj?: string | undefined;
};

export type AccountImportJobRecord = {
  jobId: string;
  spaceId: string;
  state: AccountImportJobState;
  transitions: AccountImportJobState[];
  sourceFormat: "json" | "csv" | "xlsx" | "mixed";
  sourceKeys: string[];
  sourcesProcessed: number;
  counts: AccountImportCounts;
  extractionRejected: AccountImportJobRejected[];
  rows: ImportRow[];
  cnpjs: string[];
  dryRunCompleted: boolean;
  preview?: AccountImportPreview | undefined;
  previewRejected?: Array<{ row: number; reason: string }> | undefined;
  processedUpToIndex: number;
  progressResult: ImportAccountsOutput;
  finalResult?: ImportAccountsOutput | undefined;
  lastError?: string | undefined;
  createdAt: string;
  updatedAt: string;
};

export interface AccountImportJobStore {
  get(spaceId: string, jobId: string): Promise<AccountImportJobRecord | null>;
  save(record: AccountImportJobRecord, runId?: string): Promise<void>;
}

const memoryJobs = new Map<string, AccountImportJobRecord>();

function memoryKey(spaceId: string, jobId: string): string {
  return `${spaceId}:${jobId}`;
}

export function resetAccountImportJobsForTests(): void {
  memoryJobs.clear();
}

function cloneRecord(record: AccountImportJobRecord): AccountImportJobRecord {
  return structuredClone(record);
}

function emptyImportOutput(): ImportAccountsOutput {
  return {
    created: 0,
    existing: 0,
    contactsCreated: 0,
    contactsExisting: 0,
    rejected: [],
  };
}

/**
 * Deterministic, stable jobId keyed by workspace (`spaceId`) and normalized source descriptors
 * (sorted attachment IDs / file paths / payload hashes). Same workspace + same attachments
 * always yields the same jobId regardless of input ordering.
 */
export function computeAccountImportJobId(input: {
  spaceId: string;
  artifactIds?: readonly string[] | undefined;
  filePaths?: readonly string[] | undefined;
  csvText?: string | undefined;
  jsonTexts?: readonly string[] | undefined;
}): string {
  const parts: string[] = [`space:${input.spaceId.trim()}`];
  const artifacts = [
    ...new Set((input.artifactIds ?? []).map((id) => id.trim()).filter(Boolean)),
  ].sort();
  if (artifacts.length > 0) {
    parts.push(`artifacts:${artifacts.join(",")}`);
  }
  const files = [...new Set((input.filePaths ?? []).map((p) => p.trim()).filter(Boolean))].sort();
  if (files.length > 0) {
    parts.push(`files:${files.join(",")}`);
  }
  if (input.csvText?.trim()) {
    const hash = createHash("sha256").update(input.csvText.trim()).digest("hex");
    parts.push(`csv:${hash}`);
  }
  const jsons = (input.jsonTexts ?? []).map((text) => text.trim()).filter(Boolean);
  if (jsons.length > 0) {
    const hashes = jsons.map((text) => createHash("sha256").update(text).digest("hex")).sort();
    parts.push(`json:${hashes.join(",")}`);
  }
  const digest = createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 24);
  return `imp_${digest}`;
}

function isStoredJobRecord(value: unknown): value is AccountImportJobRecord {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<AccountImportJobRecord>;
  return (
    typeof candidate.jobId === "string" &&
    typeof candidate.spaceId === "string" &&
    typeof candidate.state === "string" &&
    Array.isArray(candidate.rows) &&
    Array.isArray(candidate.transitions)
  );
}

/**
 * Persists import job state in Postgres (`external_effects`) when available and mirrors in memory
 * so tests with minimal Prisma stubs and cross-restart production runs share one contract.
 */
export function createAccountImportJobStore(prisma?: PrismaClient): AccountImportJobStore {
  const effectRepo = (
    prisma as unknown as
      | {
          externalEffect?: {
            findFirst?: (args: unknown) => Promise<{ request?: unknown } | null>;
            upsert?: (args: unknown) => Promise<unknown>;
          };
        }
      | undefined
  )?.externalEffect;

  return {
    async get(spaceId, jobId) {
      if (typeof effectRepo?.findFirst === "function") {
        try {
          const row = await effectRepo.findFirst({
            where: { spaceId, idempotencyKey: jobId, kind: IMPORT_JOB_EFFECT_KIND },
            select: { request: true },
          });
          if (isStoredJobRecord(row?.request)) {
            const loaded = cloneRecord(row.request);
            memoryJobs.set(memoryKey(spaceId, jobId), loaded);
            return cloneRecord(loaded);
          }
        } catch {
          // Fall back to in-memory mirror when DB stub does not model externalEffect.
        }
      }
      const cached = memoryJobs.get(memoryKey(spaceId, jobId));
      return cached ? cloneRecord(cached) : null;
    },

    async save(record, runId) {
      const snapshot = cloneRecord(record);
      memoryJobs.set(memoryKey(record.spaceId, record.jobId), snapshot);
      if (runId && typeof effectRepo?.upsert === "function") {
        try {
          await effectRepo.upsert({
            where: { idempotencyKey: record.jobId },
            create: {
              spaceId: record.spaceId,
              runId,
              kind: IMPORT_JOB_EFFECT_KIND,
              idempotencyKey: record.jobId,
              status: record.state,
              request: snapshot,
              result: snapshot.finalResult ?? snapshot.preview ?? null,
            },
            update: {
              status: record.state,
              request: snapshot,
              result: snapshot.finalResult ?? snapshot.preview ?? null,
            },
          });
        } catch {
          // Keep in-memory state when a test mock or non-persisted runId rejects FK writes.
        }
      }
    },
  };
}

export function createInitialAccountImportJob(input: {
  jobId: string;
  spaceId: string;
  sourceFormat: AccountImportJobRecord["sourceFormat"];
  sourceKeys: string[];
  now?: Date;
}): AccountImportJobRecord {
  const stamp = (input.now ?? new Date()).toISOString();
  return {
    jobId: input.jobId,
    spaceId: input.spaceId,
    state: "queued",
    transitions: ["queued"],
    sourceFormat: input.sourceFormat,
    sourceKeys: [...input.sourceKeys],
    sourcesProcessed: 0,
    counts: { total: 0, valid: 0, invalid: 0, duplicates: 0 },
    extractionRejected: [],
    rows: [],
    cnpjs: [],
    dryRunCompleted: false,
    processedUpToIndex: 0,
    progressResult: emptyImportOutput(),
    createdAt: stamp,
    updatedAt: stamp,
  };
}

export function transitionAccountImportJob(
  job: AccountImportJobRecord,
  nextState: AccountImportJobState,
  now = new Date(),
): AccountImportJobRecord {
  job.state = nextState;
  if (job.transitions.at(-1) !== nextState) {
    job.transitions.push(nextState);
  }
  job.updatedAt = now.toISOString();
  return job;
}

/** Real-state progress message derived strictly from the persisted job record. */
export function formatImportJobProgress(job: AccountImportJobRecord): string {
  const totalRows = job.rows.length;
  switch (job.state) {
    case "queued":
      return `Importação ${job.jobId} na fila (${job.sourceKeys.length} fonte(s)).`;
    case "extracting":
      return `Importação ${job.jobId} extraindo e validando CNPJs (${job.sourcesProcessed}/${Math.max(1, job.sourceKeys.length)} arquivo(s)).`;
    case "ready": {
      const created = job.preview?.created ?? 0;
      const ignored = job.preview?.ignored ?? 0;
      const rejected = (job.preview?.rejected ?? 0) + job.counts.invalid;
      return `Prévia concluída (${job.jobId}): ${job.counts.total} lidos (${job.counts.valid} válidos, ${job.counts.invalid} inválidos, ${job.counts.duplicates} duplicados) — criar ${created}, ignorar ${ignored}, rejeitar ${rejected}.`;
    }
    case "importing":
      return `Importação ${job.jobId} em andamento: ${job.processedUpToIndex}/${totalRows} processados (${job.progressResult.created} criados, ${job.progressResult.existing} já existentes, ${job.progressResult.rejected.length + job.counts.invalid} rejeitados).`;
    case "completed": {
      const final = job.finalResult ?? job.progressResult;
      return `Importação ${job.jobId} concluída: ${final.created} criados, ${final.existing} ignorados/já existentes, ${final.rejected.length + job.counts.invalid} rejeitados (total lido: ${job.counts.total}, válidos: ${job.counts.valid}, inválidos: ${job.counts.invalid}, duplicados: ${job.counts.duplicates}).`;
    }
    case "failed":
      return `Importação ${job.jobId} falhou em ${job.processedUpToIndex}/${totalRows}: ${job.lastError ?? "erro desconhecido"}.`;
  }
}

export function serializeImportJobSummary(job: AccountImportJobRecord) {
  return {
    jobId: job.jobId,
    state: job.state,
    status: job.state,
    transitions: [...job.transitions],
    sourceFormat: job.sourceFormat,
    sourcesProcessed: job.sourcesProcessed,
    counts: { ...job.counts },
    dryRunCompleted: job.dryRunCompleted,
    ...(job.preview ? { preview: { ...job.preview } } : {}),
    processedRows: job.processedUpToIndex,
    totalValidRows: job.rows.length,
    ...(job.finalResult ? { result: job.finalResult } : {}),
    ...(job.lastError ? { lastError: job.lastError } : {}),
    progressMessage: formatImportJobProgress(job),
    updatedAt: job.updatedAt,
  };
}
