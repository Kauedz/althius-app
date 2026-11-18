import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createLogger, createTestSink, installLogger } from "@althius/logging";
import { afterEach, describe, expect, it } from "vitest";
import {
  ACCOUNT_BACKUP_KEY_TTL_MS,
  AccountBackupKeyStore,
  BACKUP_DECRYPT_FAILED_MESSAGE,
  BACKUP_HEADER_BYTES,
  BACKUP_MAGIC,
  BACKUP_TAG_BYTES,
  BackupCryptoError,
  decryptBackupFileToTemp,
  deriveBackupKey,
  encryptBackupStream,
  hasEncryptedBackupHeader,
  validateBackupPassword,
} from "./account-backup-crypto.js";

const VALID_PASSWORD = "correct-horse-battery-staple-42";

function readableOf(bytes: Uint8Array, chunkSize = 11): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
        controller.enqueue(bytes.subarray(offset, offset + chunkSize));
      }
      controller.close();
    },
  });
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "althius-backup-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  installLogger(createLogger({ service: "test", level: "off", sinks: [] }));
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("account-backup-crypto", () => {
  it("validates password length between 12 chars and 1024 UTF-8 bytes", () => {
    expect(() => validateBackupPassword("short-pass!")).toThrow(BackupCryptoError);
    expect(() => validateBackupPassword("a".repeat(1025))).toThrow(BackupCryptoError);
    // Multi-byte UTF-8 > 1024 bytes even if JS length < 1024.
    expect(() => validateBackupPassword("é".repeat(520))).toThrow(BackupCryptoError);
    expect(() => validateBackupPassword(VALID_PASSWORD)).not.toThrow();
  });

  it("encrypts and decrypts a backup stream roundtrip with zeroed key and authenticates AAD", async () => {
    const dir = await makeTempDir();
    const plaintextInput = Buffer.from(
      "PK\x03\x04dummy-zip-payload-with-acentos-ção-1234567890",
      "utf8",
    );
    const derived = await deriveBackupKey(VALID_PASSWORD);
    const keyRef = Buffer.from(derived.key);
    expect(keyRef.equals(Buffer.alloc(32))).toBe(false);

    const encrypted = await readAll(encryptBackupStream(readableOf(plaintextInput), derived));
    // encryptBackupStream zeroes the key buffer after finishing the stream.
    expect(derived.key.equals(Buffer.alloc(32))).toBe(true);
    expect(hasEncryptedBackupHeader(encrypted)).toBe(true);
    expect(encrypted.subarray(0, BACKUP_MAGIC.length).equals(BACKUP_MAGIC)).toBe(true);
    expect(encrypted.byteLength).toBe(
      BACKUP_HEADER_BYTES + plaintextInput.byteLength + BACKUP_TAG_BYTES,
    );

    const encPath = path.join(dir, "backup.althius-backup");
    const outPath = path.join(dir, "decrypted.zip");
    await writeFile(encPath, encrypted, { mode: 0o600 });

    await decryptBackupFileToTemp(encPath, outPath, VALID_PASSWORD);
    const restored = await readFile(outPath);
    expect(restored.equals(plaintextInput)).toBe(true);
    if (process.platform !== "win32") {
      const mode = (await stat(outPath)).mode & 0o777;
      expect(mode).toBe(0o600);
    }
  });

  it("fails with the identical generic message on wrong password, tampered byte, header, or tag", async () => {
    const dir = await makeTempDir();
    const plaintextInput = Buffer.from("PK\x03\x04sensitive-archive-contents-001", "utf8");
    const derived = await deriveBackupKey(VALID_PASSWORD);
    const encrypted = await readAll(encryptBackupStream(readableOf(plaintextInput), derived));

    const encPath = path.join(dir, "valid.althius-backup");
    await writeFile(encPath, encrypted, { mode: 0o600 });

    // Wrong password
    const outWrongPass = path.join(dir, "out-wrong.zip");
    await expect(
      decryptBackupFileToTemp(encPath, outWrongPass, "wrong-password-that-is-long-enough"),
    ).rejects.toThrow(BACKUP_DECRYPT_FAILED_MESSAGE);
    await expect(readFile(outWrongPass)).rejects.toThrow();

    // Tamper 1 ciphertext byte
    const tamperedCipher = Buffer.from(encrypted);
    tamperedCipher[BACKUP_HEADER_BYTES + 2]! ^= 0x01;
    const tamperedCipherPath = path.join(dir, "tampered-cipher.althius-backup");
    await writeFile(tamperedCipherPath, tamperedCipher);
    const outTamperedCipher = path.join(dir, "out-tampered-cipher.zip");
    await expect(
      decryptBackupFileToTemp(tamperedCipherPath, outTamperedCipher, VALID_PASSWORD),
    ).rejects.toThrow(BACKUP_DECRYPT_FAILED_MESSAGE);
    await expect(readFile(outTamperedCipher)).rejects.toThrow();

    // Tamper 1 byte in IV header (AAD protection)
    const tamperedHeader = Buffer.from(encrypted);
    tamperedHeader[BACKUP_MAGIC.length + 17]! ^= 0x80;
    const tamperedHeaderPath = path.join(dir, "tampered-header.althius-backup");
    await writeFile(tamperedHeaderPath, tamperedHeader);
    await expect(
      decryptBackupFileToTemp(tamperedHeaderPath, path.join(dir, "out-header.zip"), VALID_PASSWORD),
    ).rejects.toThrow(BACKUP_DECRYPT_FAILED_MESSAGE);

    // Tamper 1 byte in trailing GCM tag
    const tamperedTag = Buffer.from(encrypted);
    tamperedTag[tamperedTag.length - 1]! ^= 0xff;
    const tamperedTagPath = path.join(dir, "tampered-tag.althius-backup");
    await writeFile(tamperedTagPath, tamperedTag);
    await expect(
      decryptBackupFileToTemp(tamperedTagPath, path.join(dir, "out-tag.zip"), VALID_PASSWORD),
    ).rejects.toThrow(BACKUP_DECRYPT_FAILED_MESSAGE);
  });

  it("rejects invalid magic or truncated archive cleanly", async () => {
    const dir = await makeTempDir();
    const badMagicPath = path.join(dir, "not-encrypted.zip");
    await writeFile(badMagicPath, Buffer.alloc(64, 0x50));
    await expect(
      decryptBackupFileToTemp(badMagicPath, path.join(dir, "out1.zip"), VALID_PASSWORD),
    ).rejects.toThrow(BackupCryptoError);

    const truncatedPath = path.join(dir, "truncated.althius-backup");
    await writeFile(truncatedPath, Buffer.concat([BACKUP_MAGIC, Buffer.alloc(10)]));
    await expect(
      decryptBackupFileToTemp(truncatedPath, path.join(dir, "out2.zip"), VALID_PASSWORD),
    ).rejects.toThrow(BackupCryptoError);
  });

  it("stores single-use keys in memory with TTL <= 2min, zeroes on consume/expiry, and never logs secrets", async () => {
    const sink = createTestSink();
    installLogger(createLogger({ service: "test", level: "debug", sinks: [sink] }));

    let now = 1_000_000;
    expect(ACCOUNT_BACKUP_KEY_TTL_MS).toBeLessThanOrEqual(120_000);
    const store = new AccountBackupKeyStore({ now: () => now, ttlMs: 60_000 });
    const entry = await deriveBackupKey(VALID_PASSWORD);
    const keySnapshot = Buffer.from(entry.key);
    store.set("tok-1", entry);
    expect(store.has("tok-1")).toBe(true);

    const consumed = store.consume("tok-1");
    expect(consumed).not.toBeNull();
    expect(consumed!.key.equals(keySnapshot)).toBe(true);
    expect(store.consume("tok-1")).toBeNull();
    expect(store.has("tok-1")).toBe(false);

    // Expiry sweeps and zeroes key
    const entry2 = await deriveBackupKey(VALID_PASSWORD);
    const keyRef2 = entry2.key;
    store.set("tok-2", entry2);
    now += 61_000;
    expect(store.consume("tok-2")).toBeNull();
    expect(keyRef2.equals(Buffer.alloc(32))).toBe(true);

    const serializedLogs = JSON.stringify(sink.events);
    expect(serializedLogs).not.toContain(VALID_PASSWORD);
    expect(serializedLogs).not.toContain(keySnapshot.toString("hex"));
  });
});
