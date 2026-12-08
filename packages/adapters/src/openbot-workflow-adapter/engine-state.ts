// Estado por espaço do motor de workflows clonado do OpenBot. O motor é síncrono sobre SQLite (node:sqlite); aqui o
// banco SQLite de cada espaço fica guardado no Postgres (openbot_workflow_engine_states, RLS por spaceId) como snapshot.
// Antes de cada chamada ao motor o snapshot é carregado num SQLite em memória; depois, o banco é serializado e gravado
// de volta. Um lock por espaço (em memória no processo + lease no Postgres) impede que a API e o worker escrevam ao
// mesmo tempo.

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import type { PrismaClient } from "@althius/db";

const require = createRequire(import.meta.url);
// The bundled server (dist/) resolves this from the app's own node_modules, so the
// apps whose server bundles include this file (apps/api, apps/worker) must declare
// @althius/openbot-workflow-engine as a dependency, even though no source file
// imports the package by name. Do not remove it as unused.
const engineSchema = readFileSync(
  require.resolve("@althius/openbot-workflow-engine/schema.sql"),
  "utf8",
);

/** Althius bookkeeping inside the per-space SQLite: which engine run belongs to which Althius automation run. */
const ALTHIUS_LINKS_SQL = `
CREATE TABLE IF NOT EXISTS althius_links (
  kind TEXT NOT NULL CHECK(kind IN ('workflow', 'run')),
  althius_id TEXT NOT NULL,
  engine_id TEXT NOT NULL,
  meta_json TEXT,
  PRIMARY KEY (kind, althius_id)
);
CREATE INDEX IF NOT EXISTS althius_links_engine ON althius_links(kind, engine_id);
-- Agent-step handoffs the adapter answers itself (agent, LLM-less Althius steps, outputs). The engine asks
-- dependencies.delivery(id) on a later sweep, which can be another engine session (the snapshot is reloaded), so the
-- answers live in the snapshot instead of process memory.
CREATE TABLE IF NOT EXISTS althius_deliveries (
  delivery_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  turn_id TEXT,
  error TEXT,
  answer TEXT NOT NULL DEFAULT ''
);
`;

export interface EngineLinks {
  workflows: Record<string, string>;
  runs: Record<string, string>;
}

export interface LoadedEngineState {
  database: { readonly connection: DatabaseSync };
  revision: number;
  snapshot(): Uint8Array;
}

export interface EngineStateStore {
  load(spaceId: string): Promise<{ snapshot: Uint8Array | null; revision: number }>;
  save(spaceId: string, snapshot: Uint8Array, expectedRevision: number): Promise<boolean>;
  acquireLock(spaceId: string, owner: string, ttlMs: number): Promise<boolean>;
  releaseLock(spaceId: string, owner: string): Promise<void>;
}

/** The engine's state is a SQLite snapshot, and Node can only take one from version 24.16. */
export const engineSnapshotsSupported = typeof DatabaseSync.prototype.serialize === "function";

function openDatabase(snapshot: Uint8Array | null): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  if (snapshot && snapshot.byteLength > 0) db.deserialize(snapshot);
  db.exec("PRAGMA foreign_keys = ON");
  if (!snapshot || snapshot.byteLength === 0) db.exec(engineSchema);
  db.exec(ALTHIUS_LINKS_SQL);
  return db;
}

type StatePrisma = Pick<PrismaClient, "openBotWorkflowEngineState">;

export function createPostgresEngineStateStore(prisma: StatePrisma): EngineStateStore {
  return {
    async load(spaceId) {
      const row = await prisma.openBotWorkflowEngineState.findUnique({ where: { spaceId } });
      return { snapshot: row ? new Uint8Array(row.snapshot) : null, revision: row?.revision ?? 0 };
    },
    async save(spaceId, snapshot, expectedRevision) {
      const bytes = Buffer.from(snapshot);
      if (expectedRevision === 0) {
        const existing = await prisma.openBotWorkflowEngineState.findUnique({ where: { spaceId } });
        if (!existing) {
          await prisma.openBotWorkflowEngineState.create({
            data: { spaceId, snapshot: bytes, revision: 1 },
          });
          return true;
        }
      }
      const updated = await prisma.openBotWorkflowEngineState.updateMany({
        where: { spaceId, revision: expectedRevision },
        data: { snapshot: bytes, revision: expectedRevision + 1 },
      });
      return updated.count === 1;
    },
    async acquireLock(spaceId, owner, ttlMs) {
      const now = new Date();
      const until = new Date(now.getTime() + ttlMs);
      await prisma.openBotWorkflowEngineState.upsert({
        where: { spaceId },
        create: { spaceId, snapshot: Buffer.alloc(0), revision: 0 },
        update: {},
      });
      const locked = await prisma.openBotWorkflowEngineState.updateMany({
        where: {
          spaceId,
          OR: [{ lockOwner: null }, { lockOwner: owner }, { lockUntil: { lt: now } }],
        },
        data: { lockOwner: owner, lockUntil: until },
      });
      return locked.count === 1;
    },
    async releaseLock(spaceId, owner) {
      await prisma.openBotWorkflowEngineState.updateMany({
        where: { spaceId, lockOwner: owner },
        data: { lockOwner: null, lockUntil: null },
      });
    },
  };
}

/** In-memory store for tests. */
export function createMemoryEngineStateStore(): EngineStateStore {
  const rows = new Map<
    string,
    { snapshot: Uint8Array; revision: number; lockOwner: string | null; lockUntil: number }
  >();
  const row = (spaceId: string) => {
    let found = rows.get(spaceId);
    if (!found) {
      found = { snapshot: new Uint8Array(0), revision: 0, lockOwner: null, lockUntil: 0 };
      rows.set(spaceId, found);
    }
    return found;
  };
  return {
    async load(spaceId) {
      const found = rows.get(spaceId);
      return {
        snapshot: found && found.snapshot.byteLength > 0 ? found.snapshot : null,
        revision: found?.revision ?? 0,
      };
    },
    async save(spaceId, snapshot, expectedRevision) {
      const found = row(spaceId);
      if (found.revision !== expectedRevision) return false;
      found.snapshot = snapshot;
      found.revision += 1;
      return true;
    },
    async acquireLock(spaceId, owner, ttlMs) {
      const found = row(spaceId);
      const now = Date.now();
      if (found.lockOwner && found.lockOwner !== owner && found.lockUntil > now) return false;
      found.lockOwner = owner;
      found.lockUntil = now + ttlMs;
      return true;
    },
    async releaseLock(spaceId, owner) {
      const found = rows.get(spaceId);
      if (found && found.lockOwner === owner) {
        found.lockOwner = null;
        found.lockUntil = 0;
      }
    },
  };
}

const spaceQueues = new Map<string, Promise<unknown>>();

function inProcessLock<T>(spaceId: string, work: () => Promise<T>): Promise<T> {
  const previous = spaceQueues.get(spaceId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(work);
  spaceQueues.set(
    spaceId,
    next.catch(() => undefined),
  );
  return next;
}

export interface SpaceEngineSession {
  readonly spaceId: string;
  readonly database: { readonly connection: DatabaseSync };
}

/**
 * Runs `work` with the space's engine database loaded, exclusively for that space, and writes the database back.
 */
export async function withSpaceEngineState<T>(
  store: EngineStateStore,
  spaceId: string,
  work: (session: SpaceEngineSession) => Promise<T>,
  options: { lockTtlMs?: number; lockWaitMs?: number } = {},
): Promise<T> {
  return inProcessLock(spaceId, async () => {
    const owner = randomUUID();
    const ttl = options.lockTtlMs ?? 10 * 60 * 1000;
    const deadline = Date.now() + (options.lockWaitMs ?? 2 * 60 * 1000);
    for (;;) {
      if (await store.acquireLock(spaceId, owner, ttl)) break;
      if (Date.now() > deadline)
        throw new Error("O motor de workflows deste espaço está ocupado. Tente de novo.");
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    const connection = { current: null as DatabaseSync | null };
    try {
      const loaded = await store.load(spaceId);
      const db = openDatabase(loaded.snapshot);
      connection.current = db;
      const result = await work({ spaceId, database: { connection: db } });
      const saved = await store.save(spaceId, db.serialize(), loaded.revision);
      if (!saved) throw new Error("O estado do motor de workflows mudou durante a execução.");
      return result;
    } finally {
      connection.current?.close();
      await store.releaseLock(spaceId, owner).catch(() => undefined);
    }
  });
}

export function readLink(
  db: DatabaseSync,
  kind: "workflow" | "run",
  althiusId: string,
): string | null {
  const row = db
    .prepare("SELECT engine_id FROM althius_links WHERE kind = ? AND althius_id = ?")
    .get(kind, althiusId) as { engine_id: string } | undefined;
  return row?.engine_id ?? null;
}

export function readLinkByEngine(
  db: DatabaseSync,
  kind: "workflow" | "run",
  engineId: string,
): string | null {
  const row = db
    .prepare("SELECT althius_id FROM althius_links WHERE kind = ? AND engine_id = ?")
    .get(kind, engineId) as { althius_id: string } | undefined;
  return row?.althius_id ?? null;
}

export function writeLink(
  db: DatabaseSync,
  kind: "workflow" | "run",
  althiusId: string,
  engineId: string,
  meta?: unknown,
): void {
  db.prepare(
    `INSERT INTO althius_links (kind, althius_id, engine_id, meta_json) VALUES (?, ?, ?, ?)
     ON CONFLICT(kind, althius_id) DO UPDATE SET engine_id = excluded.engine_id, meta_json = excluded.meta_json`,
  ).run(kind, althiusId, engineId, meta === undefined ? null : JSON.stringify(meta));
}

export function readLinkMeta(
  db: DatabaseSync,
  kind: "workflow" | "run",
  althiusId: string,
): unknown {
  const row = db
    .prepare("SELECT meta_json FROM althius_links WHERE kind = ? AND althius_id = ?")
    .get(kind, althiusId) as { meta_json: string | null } | undefined;
  if (!row?.meta_json) return null;
  try {
    return JSON.parse(row.meta_json);
  } catch {
    return null;
  }
}
