import type { Actor } from "@althius/contracts";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import {
  BACKUP_DECRYPT_FAILED_MESSAGE,
  BACKUP_HEADER_BYTES,
  deriveBackupKey,
  encryptBackupStream,
} from "./account-backup-crypto.js";
import type { AccountImportDeps, ArchiveEntry, ArchiveSink } from "./account-import.js";
import {
  ACCOUNT_IMPORT_LIMITS,
  AccountImportError,
  importAccount,
  mountAccountImportRoute,
  parseEntryName,
  readArchive,
  remapIds,
} from "./account-import.js";
import { buildArchive, chunked, manifestFor } from "./account-import.test-support.js";

const actor: Actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "ada@example.com",
  isDeploymentOwner: false,
};

/** Every rejection here must happen before anything is written. */
const untouched = new Proxy(
  {},
  {
    get(_target, property) {
      throw new Error(`dependency touched: ${String(property)}`);
    },
  },
);
const deps = {
  prisma: untouched,
  sandbox: untouched,
  home: untouched,
  jobs: untouched,
  artifacts: untouched,
  dataDir: "/nonexistent",
  maxArtifactBytes: 1024,
} as unknown as AccountImportDeps;

const importBytes = (bytes: Uint8Array) => importAccount(deps, actor, chunked(bytes));

class RecordingSink implements ArchiveSink {
  readonly files: Array<{ entry: ArchiveEntry; text: string }> = [];
  private chunks: Uint8Array[] = [];
  async open(entry: ArchiveEntry) {
    this.files.push({ entry, text: "" });
    this.chunks = [];
  }
  async write(chunk: Uint8Array) {
    this.chunks.push(chunk);
  }
  async close() {
    this.files.at(-1)!.text = Buffer.concat(this.chunks).toString("utf8");
  }
}

const limits = { ...ACCOUNT_IMPORT_LIMITS, artifactBytes: 1024 };

describe("account import archive", () => {
  it("rejects another format", async () => {
    const bytes = buildArchive([
      ["manifest.json", JSON.stringify({ ...manifestFor([]), format: "other-export" })],
    ]);
    await expect(importBytes(bytes)).rejects.toThrow("not a readable Althius export");
  });

  it("rejects a newer version", async () => {
    const bytes = buildArchive([
      ["manifest.json", JSON.stringify({ ...manifestFor([]), version: 2 })],
    ]);
    await expect(importBytes(bytes)).rejects.toThrow("newer version of Althius");
  });

  it("rejects an archive that does not start with the manifest", async () => {
    const bytes = buildArchive([
      ["spaces/s1/records.jsonl", ""],
      ["manifest.json", JSON.stringify(manifestFor([{ id: "s1", name: "Home" }]))],
    ]);
    await expect(importBytes(bytes)).rejects.toThrow("not a readable Althius export");
  });

  it("rejects bytes that are not a zip, and a truncated zip", async () => {
    await expect(importBytes(new TextEncoder().encode("hello"))).rejects.toThrow(
      "not a readable Althius export",
    );
    const name = Array.from({ length: 4000 }, (_, i) => i.toString(36)).join("");
    const bytes = buildArchive([
      ["manifest.json", JSON.stringify(manifestFor([{ id: "s1", name }]))],
    ]);
    await expect(importBytes(bytes.subarray(0, bytes.byteLength / 2))).rejects.toThrow(
      "not a readable Althius export",
    );
  });

  it.each([
    "spaces/s1/homes/b1/../../../etc/passwd",
    "spaces/s1/homes/b1/./notes.md",
    "/etc/passwd",
    "spaces//records.jsonl",
    "spaces/s1/artifacts/a1/extra",
    "spaces/s1/homes/b1",
    "spaces/s1/homes/b1/dir\\..\\x",
    "other/s1/records.jsonl",
    "manifest.json",
  ])("rejects the entry name %s", (name) => {
    expect(() => parseEntryName(name, 1)).toThrow(AccountImportError);
  });

  it("parses the documented layout", () => {
    expect(parseEntryName("manifest.json", 0)).toEqual({ kind: "manifest" });
    expect(parseEntryName("spaces/s1/records.jsonl", 1)).toEqual({
      kind: "records",
      spaceId: "s1",
    });
    expect(parseEntryName("spaces/s1/artifacts/a1", 2)).toEqual({
      kind: "artifact",
      spaceId: "s1",
      artifactId: "a1",
    });
    expect(parseEntryName("spaces/s1/homes/b1/notes/today.md", 3)).toEqual({
      kind: "home",
      spaceId: "s1",
      botId: "b1",
      path: "notes/today.md",
    });
    expect(parseEntryName("spaces/s1/executables.json", 4)).toEqual({
      kind: "executables",
      spaceId: "s1",
    });
  });

  it("rejects path traversal in an archive before writing anything", async () => {
    const bytes = buildArchive([
      ["manifest.json", JSON.stringify(manifestFor([{ id: "s1", name: "Home" }]))],
      ["spaces/s1/homes/b1/../../escape.sh", "echo"],
    ]);
    await expect(importBytes(bytes)).rejects.toThrow("unexpected file");
  });

  it("rejects an oversized manifest", async () => {
    const bytes = buildArchive([
      [
        "manifest.json",
        JSON.stringify({ ...manifestFor([]), padding: "x".repeat(2 * 1024 * 1024) }),
      ],
    ]);
    await expect(importBytes(bytes)).rejects.toThrow("too large");
  });

  it("stops an artifact over the artifact limit while inflating", async () => {
    const sink = new RecordingSink();
    const bytes = buildArchive([
      ["manifest.json", "{}"],
      ["spaces/s1/records.jsonl", ""],
      ["spaces/s1/artifacts/a1", "x".repeat(1025)],
    ]);
    await expect(readArchive(chunked(bytes), limits, sink)).rejects.toThrow(
      "An artifact in the export exceeds",
    );
    expect(sink.files.at(-1)?.entry.kind).not.toBe("artifact");
  });

  it("stops a workspace file over the home file limit", async () => {
    const bytes = buildArchive([
      ["manifest.json", "{}"],
      ["spaces/s1/homes/b1/big.bin", new Uint8Array(ACCOUNT_IMPORT_LIMITS.homeFileBytes + 1)],
    ]);
    await expect(
      readArchive(chunked(bytes, 64 * 1024), limits, new RecordingSink()),
    ).rejects.toThrow("A workspace file in the export exceeds");
  });

  it("stops a zip bomb at the unpacked limit", async () => {
    const bytes = buildArchive([
      ["manifest.json", "{}"],
      ["spaces/s1/records.jsonl", "\n".repeat(4 * 1024 * 1024)],
    ]);
    await expect(
      readArchive(chunked(bytes), { ...limits, unpackedBytes: 1024 * 1024 }, new RecordingSink()),
    ).rejects.toThrow("too large");
  });

  it("hands every entry to the sink in order, empty ones included", async () => {
    const sink = new RecordingSink();
    const bytes = buildArchive([
      ["manifest.json", "{}"],
      ["spaces/s1/records.jsonl", "line\n".repeat(10_000)],
      ["spaces/s1/artifacts/a1", ""],
      ["spaces/s1/homes/b1/a.md", "hello"],
    ]);
    await readArchive(chunked(bytes, 333), limits, sink);
    expect(sink.files.map((file) => [file.entry.kind, file.text.length])).toEqual([
      ["manifest", 2],
      ["records", 50_000],
      ["artifact", 0],
      ["home", 5],
    ]);
  });
});

describe("remapIds", () => {
  it("replaces exact id strings anywhere in the blocks and nothing else", () => {
    const ids = new Map([
      ["old-artifact", "new-artifact"],
      ["old-bot", "new-bot"],
    ]);
    const blocks = [
      { kind: "text", text: "see old-artifact" },
      { kind: "artifact", artifactId: "old-artifact", meta: { by: ["old-bot", 3, null] } },
    ];
    expect(remapIds(blocks, ids)).toEqual([
      { kind: "text", text: "see old-artifact" },
      { kind: "artifact", artifactId: "new-artifact", meta: { by: ["new-bot", 3, null] } },
    ]);
  });
});

async function encryptZip(zipBytes: Uint8Array, password: string): Promise<Uint8Array> {
  const derived = await deriveBackupKey(password);
  const stream = encryptBackupStream(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(zipBytes);
        controller.close();
      },
    }),
    derived,
  );
  const chunks: Buffer[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
  }
  return new Uint8Array(Buffer.concat(chunks));
}

describe("encrypted backup import (F9)", () => {
  const password = "import-backup-password-1234";

  it("rejects encrypted backups when flag is off without touching dependencies", async () => {
    const plainZip = buildArchive([["manifest.json", JSON.stringify(manifestFor([]))]]);
    const encrypted = await encryptZip(plainZip, password);
    await expect(
      importAccount(deps, actor, chunked(encrypted, 7), {
        password,
        backupEncryptionEnabled: false,
      }),
    ).rejects.toThrow("Encrypted account backups are not enabled");
  });

  it("rejects wrong password and 1-byte tampered backup with the same error before touching readArchive or deps", async () => {
    const plainZip = buildArchive([["manifest.json", JSON.stringify(manifestFor([]))]]);
    const encrypted = await encryptZip(plainZip, password);

    await expect(
      importAccount(deps, actor, chunked(encrypted, 5), {
        password: "wrong-password-123456",
        backupEncryptionEnabled: true,
      }),
    ).rejects.toThrow(BACKUP_DECRYPT_FAILED_MESSAGE);

    const tampered = new Uint8Array(encrypted);
    tampered[BACKUP_HEADER_BYTES + 1]! ^= 0x01;
    await expect(
      importAccount(deps, actor, chunked(tampered, 19), {
        password,
        backupEncryptionEnabled: true,
      }),
    ).rejects.toThrow(BACKUP_DECRYPT_FAILED_MESSAGE);

    await expect(
      importAccount(deps, actor, chunked(encrypted, 9), {
        backupEncryptionEnabled: true,
      }),
    ).rejects.toThrow("Enter the backup password");
  });

  it("handles POST /api/account/import with encrypted headers, wrong password, and legacy plain zip", async () => {
    const app = new Hono();
    mountAccountImportRoute(app, deps, async () => actor, { backupEncryptionEnabled: true });

    const invalidFormatZip = buildArchive([
      ["manifest.json", JSON.stringify({ ...manifestFor([]), format: "other-export" })],
    ]);
    const encrypted = await encryptZip(invalidFormatZip, password);

    // Encrypted upload with wrong password -> identical generic 400 error before zip parsing
    const wrongResp = await app.request("/api/account/import", {
      method: "POST",
      headers: {
        "content-type": "application/vnd.althius.backup",
        "x-backup-password-b64": Buffer.from("wrong-password-123456", "utf8").toString("base64"),
      },
      body: Buffer.from(encrypted),
    });
    expect(wrongResp.status).toBe(400);
    expect(await wrongResp.json()).toEqual({ error: BACKUP_DECRYPT_FAILED_MESSAGE });

    // Encrypted upload with right password decrypts and reaches readArchive validation
    const rightResp = await app.request("/api/account/import", {
      method: "POST",
      headers: {
        "content-type": "application/vnd.althius.backup",
        "x-backup-password-b64": Buffer.from(password, "utf8").toString("base64"),
      },
      body: Buffer.from(encrypted),
    });
    expect(rightResp.status).toBe(400);
    expect((await rightResp.json()).error).toContain("not a readable Althius export");

    // Unencrypted legacy zip still works when encryption flag is enabled
    const legacyResp = await app.request("/api/account/import", {
      method: "POST",
      headers: { "content-type": "application/zip" },
      body: Buffer.from(invalidFormatZip),
    });
    expect(legacyResp.status).toBe(400);
    expect((await legacyResp.json()).error).toContain("not a readable Althius export");
  });
});
