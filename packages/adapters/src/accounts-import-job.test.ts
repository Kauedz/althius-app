import { beforeEach, describe, expect, it, vi } from "vitest";
import { accountsImport, getAccountImportJobStatus } from "./account-tools.js";
import type { AccountImportJobRecord } from "./accounts-import-job.js";
import {
  computeAccountImportJobId,
  formatImportJobProgress,
  resetAccountImportJobsForTests,
} from "./accounts-import-job.js";

function syntheticCnpj(seed: number): string {
  const root = String(30_000_000 + seed).padStart(8, "0");
  const base12 = `${root}0001`;
  const digits = base12.split("").map(Number);
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const r1 = digits.reduce((sum, digit, idx) => sum + digit * w1[idx]!, 0) % 11;
  const dv1 = r1 < 2 ? 0 : 11 - r1;
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const r2 = [...digits, dv1].reduce((sum, digit, idx) => sum + digit * w2[idx]!, 0) % 11;
  const dv2 = r2 < 2 ? 0 : 11 - r2;
  return `${base12}${dv1}${dv2}`;
}

function matchesWhere(acc: Record<string, unknown>, where: Record<string, unknown>): boolean {
  if (where.id && acc.id !== where.id) return false;
  if (where.spaceId && acc.spaceId !== where.spaceId) return false;
  if ("archivedAt" in where && where.archivedAt === null && acc.archivedAt !== null) return false;
  if ("legalIdentifier" in where && acc.legalIdentifier !== where.legalIdentifier) return false;
  if ("domain" in where && acc.domain !== where.domain) return false;
  if (where.name && typeof where.name === "object") {
    const eq = String((where.name as { equals?: string }).equals ?? "").toLowerCase();
    if (String(acc.name ?? "").toLowerCase() !== eq) return false;
  }
  if (Array.isArray(where.OR)) {
    const clauses = where.OR as Array<Record<string, unknown>>;
    if (!clauses.some((clause) => matchesWhere(acc, clause))) return false;
  }
  return true;
}

function makeHarness(
  options: {
    blobs?: Record<string, { name: string; mimeType: string; content: Uint8Array | string }>;
    existingAccounts?: Array<Record<string, unknown>>;
    failCreateOnCall?: number;
  } = {},
) {
  const accounts = [...(options.existingAccounts ?? [])];
  const externalEffects = new Map<string, Record<string, unknown>>();
  let nextAccountId = 1;
  let createCalls = 0;

  const artifactsById = new Map<
    string,
    { id: string; spaceId: string; storageKey: string; name: string; mimeType: string }
  >();
  const blobsByKey = new Map<string, Uint8Array>();
  for (const [id, spec] of Object.entries(options.blobs ?? {})) {
    const key = `blob:${id}`;
    artifactsById.set(id, {
      id,
      spaceId: "ws-1",
      storageKey: key,
      name: spec.name,
      mimeType: spec.mimeType,
    });
    blobsByKey.set(
      key,
      typeof spec.content === "string" ? new TextEncoder().encode(spec.content) : spec.content,
    );
  }

  const prisma = {
    artifact: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; spaceId: string } }) => {
        const found = artifactsById.get(where.id);
        return found && found.spaceId === where.spaceId ? found : null;
      }),
    },
    targetAccount: {
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        return accounts.find((acc) => matchesWhere(acc, where)) ?? null;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        createCalls += 1;
        if (options.failCreateOnCall && createCalls === options.failCreateOnCall) {
          throw new Error("Simulated transient timeout mid-import");
        }
        const created = { id: `acc-${nextAccountId++}`, archivedAt: null, ...data };
        accounts.push(created);
        return created;
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }) => {
          let count = 0;
          for (const acc of accounts) {
            if (matchesWhere(acc, where)) {
              Object.assign(acc, data);
              count += 1;
            }
          }
          return { count };
        },
      ),
    },
    targetContact: {
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: `contact-${nextAccountId++}`,
        ...data,
      })),
    },
    externalEffect: {
      findFirst: vi.fn(
        async ({ where }: { where: { idempotencyKey: string; spaceId: string; kind: string } }) => {
          const row = externalEffects.get(`${where.spaceId}:${where.idempotencyKey}`);
          return row && row.kind === where.kind ? row : null;
        },
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { idempotencyKey: string };
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) => {
          const spaceId = String(create.spaceId);
          const key = `${spaceId}:${where.idempotencyKey}`;
          const existing = externalEffects.get(key);
          const next = existing ? { ...existing, ...update } : { id: `fx-${key}`, ...create };
          externalEffects.set(key, next);
          return next;
        },
      ),
    },
  };

  const artifacts = {
    get: vi.fn(async (key: string) => {
      const bytes = blobsByKey.get(key);
      if (!bytes) throw new Error(`Missing blob ${key}`);
      return bytes;
    }),
  };

  const readFile = vi.fn(async () => {
    throw new Error("Sandbox should not be booted for ArtifactStore attachments");
  });

  const onAccountChange = vi.fn(async () => {});
  const progressMessages: Array<{ state: string; text: string }> = [];
  const onProgress = vi.fn(async (message: string, job: AccountImportJobRecord) => {
    progressMessages.push({ state: job.state, text: message });
  });

  const deps = {
    prisma: prisma as never,
    artifacts: artifacts as never,
    onAccountChange,
    sandbox: { readFile },
  };

  return {
    deps: deps as never,
    accounts,
    externalEffects,
    prisma,
    readFile,
    onAccountChange,
    onProgress,
    progressMessages,
  };
}

beforeEach(() => {
  resetAccountImportJobsForTests();
});

describe("persistent & idempotent accounts import job", () => {
  it("computes stable order-independent jobId scoped by workspace and attachments", () => {
    const a = computeAccountImportJobId({
      spaceId: "ws-1",
      artifactIds: ["art-2", "art-1"],
    });
    const b = computeAccountImportJobId({
      spaceId: "ws-1",
      artifactIds: ["art-1", "art-2"],
    });
    const otherWorkspace = computeAccountImportJobId({
      spaceId: "ws-2",
      artifactIds: ["art-1", "art-2"],
    });
    expect(a).toBe(b);
    expect(a).not.toBe(otherWorkspace);
    expect(a).toMatch(/^imp_[a-f0-9]{24}$/);
  });

  it("reads 4 JSON attachments directly from ArtifactStore without booting sandbox, enforces mandatory dry-run, and imports all 32 unique companies", async () => {
    const cnpjs = Array.from({ length: 32 }, (_, idx) => syntheticCnpj(idx + 1));
    const blobs = {
      "att-1": {
        name: "lote-1.json",
        mimeType: "application/json",
        content: JSON.stringify(
          cnpjs.slice(0, 8).map((cnpj, idx) => ({ razao_social: `Co ${idx + 1}`, cnpj })),
        ),
      },
      "att-2": {
        name: "lote-2.json",
        mimeType: "application/json",
        content: JSON.stringify({
          empresas: [
            ...cnpjs.slice(8, 16).map((cnpj, idx) => ({ razao_social: `Co ${idx + 9}`, cnpj })),
            { razao_social: "Co 1 Duplicada", cnpj: cnpjs[0] },
          ],
        }),
      },
      "att-3": {
        name: "lote-3.json",
        mimeType: "application/json",
        content: JSON.stringify({
          companies: [
            ...cnpjs.slice(16, 24).map((cnpj, idx) => ({ name: `Co ${idx + 17}`, cnpj })),
            { name: "CNPJ Invalido", cnpj: "00.000.000/0001-99" },
          ],
        }),
      },
      "att-4": {
        name: "lote-4.json",
        mimeType: "application/json",
        content: JSON.stringify(
          cnpjs.slice(24, 32).map((cnpj, idx) => ({ razao_social: `Co ${idx + 25}`, cnpj })),
        ),
      },
    };
    const harness = makeHarness({ blobs });

    // Refuses mutation before mandatory dry-run (using attachments/<id>.json path fast-path)
    const blocked = (await accountsImport(harness.deps, {
      spaceId: "ws-1",
      runId: "run-1",
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
      filePaths: [
        "attachments/att-1.json",
        "attachments/att-2.json",
        "attachments/att-3.json",
        "attachments/att-4.json",
      ],
      dryRun: false,
    })) as Record<string, unknown>;

    expect(blocked).toMatchObject({
      dryRunRequired: true,
      dryRun: false,
    });
    expect(harness.accounts).toHaveLength(0);
    expect(harness.readFile).not.toHaveBeenCalled();

    // Run mandatory dry-run first
    const preview = (await accountsImport(harness.deps, {
      spaceId: "ws-1",
      runId: "run-1",
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
      artifactIds: ["att-1", "att-2", "att-3", "att-4"],
      dryRun: true,
      onProgress: harness.onProgress,
    })) as Record<string, unknown>;

    expect(preview).toMatchObject({
      state: "ready",
      dryRun: true,
      sourceFormat: "json",
      sourcesProcessed: 4,
      counts: { total: 34, valid: 32, invalid: 1, duplicates: 1 },
      preview: { created: 32, ignored: 0, rejected: 1 },
      wouldCreate: 32,
      wouldSkipExisting: 0,
    });
    expect(harness.accounts).toHaveLength(0);
    expect(harness.readFile).not.toHaveBeenCalled();
    const jobId = String(preview.jobId);
    expect(jobId).toMatch(/^imp_[a-f0-9]{24}$/);

    // Status query returns real persisted job state (never synthetic filler)
    const statusBeforeCommit = (await accountsImport(harness.deps, {
      spaceId: "ws-1",
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
      jobId,
      statusOnly: true,
    })) as Record<string, unknown>;
    expect(statusBeforeCommit).toMatchObject({
      jobId,
      state: "ready",
      counts: { total: 34, valid: 32, invalid: 1, duplicates: 1 },
    });

    // Commit using jobId alone (no manual data copying by the model)
    const committed = (await accountsImport(harness.deps, {
      spaceId: "ws-1",
      runId: "run-1",
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
      jobId,
      dryRun: false,
      onProgress: harness.onProgress,
    })) as Record<string, unknown>;

    expect(committed).toMatchObject({
      jobId,
      state: "completed",
      dryRun: false,
      created: 32,
      existing: 0,
      resumed: false,
      idempotentReplay: false,
      transitions: ["queued", "extracting", "ready", "importing", "completed"],
    });
    expect(harness.accounts).toHaveLength(32);
    expect(harness.onAccountChange).toHaveBeenCalledWith("ws-1");
    expect(harness.progressMessages.map((entry) => entry.state)).toContain("queued");
    expect(harness.progressMessages.map((entry) => entry.state)).toContain("extracting");
    expect(harness.progressMessages.map((entry) => entry.state)).toContain("ready");
    expect(harness.progressMessages.map((entry) => entry.state)).toContain("importing");
    expect(harness.progressMessages.at(-1)?.state).toBe("completed");

    // Idempotent replay after completion creates 0 new accounts
    const replayed = (await accountsImport(harness.deps, {
      spaceId: "ws-1",
      runId: "run-2",
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
      artifactIds: ["att-4", "att-3", "att-2", "att-1"],
      dryRun: false,
    })) as Record<string, unknown>;

    expect(replayed).toMatchObject({
      jobId,
      state: "completed",
      idempotentReplay: true,
      created: 32,
      existing: 0,
    });
    expect(harness.accounts).toHaveLength(32);
  });

  it("resumes cleanly after a mid-import failure/timeout without reprocessing or duplicating rows", async () => {
    const cnpjs = Array.from({ length: 32 }, (_, idx) => syntheticCnpj(200 + idx));
    const payload = JSON.stringify(
      cnpjs.map((cnpj, idx) => ({ razao_social: `Empresa Resumo ${idx + 1}`, cnpj })),
    );

    // Fail on the 18th create call (17 created, 18th fails — mirrors the real incident!)
    const harness = makeHarness({
      blobs: {
        "att-big": { name: "empresas.json", mimeType: "application/json", content: payload },
      },
      failCreateOnCall: 18,
    });

    const preview = (await accountsImport(harness.deps, {
      spaceId: "ws-1",
      runId: "run-1",
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
      artifactIds: ["att-big"],
      dryRun: true,
    })) as { jobId: string; state: string };
    expect(preview.state).toBe("ready");

    // First commit fails mid-way after 17 rows
    const failed = (await accountsImport(harness.deps, {
      spaceId: "ws-1",
      runId: "run-1",
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
      jobId: preview.jobId,
      dryRun: false,
    })) as Record<string, unknown>;

    expect(failed).toMatchObject({
      jobId: preview.jobId,
      state: "failed",
      resumable: true,
      processedRows: 17,
      totalValidRows: 32,
    });
    expect(harness.accounts).toHaveLength(17);

    // Real status inspection shows failed + exact 17/32 checkpoint
    const status = (await getAccountImportJobStatus(harness.deps, {
      spaceId: "ws-1",
      jobId: preview.jobId,
    })) as Record<string, unknown>;
    expect(status).toMatchObject({
      jobId: preview.jobId,
      state: "failed",
      processedRows: 17,
      totalValidRows: 32,
    });
    expect(String(status.progressMessage)).toContain("17/32");

    // Resume from checkpoint: processes remaining 15 rows (17..31) without duplicating rows 0..16
    const resumed = (await accountsImport(harness.deps, {
      spaceId: "ws-1",
      runId: "run-2",
      createdByBotId: "bot-1",
      createdByUserId: "user-1",
      jobId: preview.jobId,
      dryRun: false,
    })) as Record<string, unknown>;

    expect(resumed).toMatchObject({
      jobId: preview.jobId,
      state: "completed",
      resumed: true,
      created: 32,
      existing: 0,
      transitions: [
        "queued",
        "extracting",
        "ready",
        "importing",
        "failed",
        "importing",
        "completed",
      ],
    });
    expect(harness.accounts).toHaveLength(32);
    // 17 initial + 1 failed attempt + 15 resumed = 33 create calls (rows 0..16 were NOT retried)
    expect(harness.prisma.targetAccount.create).toHaveBeenCalledTimes(33);
  });

  it("formats real progress text for every explicit job state", () => {
    const base: AccountImportJobRecord = {
      jobId: "imp_abc123",
      spaceId: "ws-1",
      state: "queued",
      transitions: ["queued"],
      sourceFormat: "json",
      sourceKeys: ["artifact:att-1", "artifact:att-2", "artifact:att-3", "artifact:att-4"],
      sourcesProcessed: 4,
      counts: { total: 40, valid: 32, invalid: 3, duplicates: 5 },
      extractionRejected: [],
      rows: Array.from({ length: 32 }, (_, idx) => ({ name: `Co ${idx + 1}` })),
      cnpjs: [],
      dryRunCompleted: true,
      preview: { created: 30, ignored: 2, rejected: 0 },
      processedUpToIndex: 17,
      progressResult: {
        created: 17,
        existing: 0,
        contactsCreated: 0,
        contactsExisting: 0,
        rejected: [],
      },
      finalResult: {
        created: 30,
        existing: 2,
        contactsCreated: 0,
        contactsExisting: 0,
        rejected: [],
      },
      lastError: "Connection timeout",
      createdAt: "2026-11-23T00:00:00.000Z",
      updatedAt: "2026-11-23T00:00:01.000Z",
    };

    expect(formatImportJobProgress({ ...base, state: "queued" })).toContain("fila");
    expect(formatImportJobProgress({ ...base, state: "extracting" })).toContain("extraindo");
    expect(formatImportJobProgress({ ...base, state: "ready" })).toContain("criar 30");
    expect(formatImportJobProgress({ ...base, state: "importing" })).toContain("17/32");
    expect(formatImportJobProgress({ ...base, state: "completed" })).toContain("30 criados");
    expect(formatImportJobProgress({ ...base, state: "failed" })).toContain("17/32");
  });
});
