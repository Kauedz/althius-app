// Encryption envelope inspired by OpenMausBot server/workspace-backup.ts (Apache-2.0).

import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt } from "node:crypto";
import {
  closeSync,
  constants,
  createReadStream,
  createWriteStream,
  fstatSync,
  openSync,
  readSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const BACKUP_MAGIC = Buffer.from("ALTHIUS-BACKUP-1\n", "utf8");
export const BACKUP_SALT_BYTES = 16;
export const BACKUP_IV_BYTES = 12;
export const BACKUP_TAG_BYTES = 16;
export const BACKUP_HEADER_BYTES = BACKUP_MAGIC.length + BACKUP_SALT_BYTES + BACKUP_IV_BYTES;
export const BACKUP_PASSWORD_MIN_CHARS = 12;
export const BACKUP_PASSWORD_MAX_BYTES = 1024;
/** Single-use key cache TTL (2 minutes ceiling, matching one-time download token window). */
export const ACCOUNT_BACKUP_KEY_TTL_MS = 120_000;

export const BACKUP_DECRYPT_FAILED_MESSAGE =
  "The backup password is incorrect, or the backup file is damaged. Nothing was restored.";

const SCRYPT_PARAMS = {
  N: 131_072,
  r: 8,
  p: 1,
  maxmem: 256 * 1024 * 1024,
} as const;

export class BackupCryptoError extends Error {
  readonly status: 400 | 413 | 415;

  constructor(message: string, status: 400 | 413 | 415 = 400) {
    super(message);
    this.name = "BackupCryptoError";
    this.status = status;
  }
}

export interface DerivedBackupKey {
  key: Buffer;
  salt: Buffer;
}

/** Rejects short or oversized backup passwords without referencing secret characters. */
export function validateBackupPassword(password: string): void {
  if (
    typeof password !== "string" ||
    password.length < BACKUP_PASSWORD_MIN_CHARS ||
    Buffer.byteLength(password, "utf8") > BACKUP_PASSWORD_MAX_BYTES
  ) {
    throw new BackupCryptoError(
      `Use a backup password of at least ${BACKUP_PASSWORD_MIN_CHARS} characters (at most ${BACKUP_PASSWORD_MAX_BYTES} bytes).`,
      400,
    );
  }
}

export function hasEncryptedBackupHeader(prefix: Uint8Array): boolean {
  if (prefix.byteLength < BACKUP_MAGIC.length) return false;
  for (let i = 0; i < BACKUP_MAGIC.length; i++) {
    if (prefix[i] !== BACKUP_MAGIC[i]) return false;
  }
  return true;
}

/** Derives a 256-bit AES key using scrypt(N=131072, r=8, p=1) and a 16-byte salt. */
export async function deriveBackupKey(
  password: string,
  salt: Buffer = randomBytes(BACKUP_SALT_BYTES),
): Promise<DerivedBackupKey> {
  validateBackupPassword(password);
  const key = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, SCRYPT_PARAMS, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
  return { key, salt: Buffer.from(salt) };
}

/**
 * Encrypts a plaintext zip `ReadableStream` into the `ALTHIUS-BACKUP-1\n` AES-256-GCM envelope.
 * Zeroes `derived.key` in all exit paths (completion, error, or cancellation).
 */
export function encryptBackupStream(
  plaintext: ReadableStream<Uint8Array>,
  derived: DerivedBackupKey,
): ReadableStream<Uint8Array> {
  const iv = randomBytes(BACKUP_IV_BYTES);
  const header = Buffer.concat([BACKUP_MAGIC, derived.salt, iv]);
  const cipher = createCipheriv("aes-256-gcm", derived.key, iv);
  cipher.setAAD(header);

  const reader = plaintext.getReader();
  let sentHeader = false;
  let finalized = false;

  function wipeKey() {
    derived.key.fill(0);
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (!sentHeader) {
          sentHeader = true;
          controller.enqueue(header);
          return;
        }
        if (finalized) {
          controller.close();
          return;
        }
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            finalized = true;
            const tail = cipher.final();
            const tag = cipher.getAuthTag();
            const end = tail.byteLength > 0 ? Buffer.concat([tail, tag]) : tag;
            if (end.byteLength > 0) controller.enqueue(end);
            wipeKey();
            controller.close();
            return;
          }
          if (value.byteLength === 0) continue;
          const out = cipher.update(value);
          if (out.byteLength > 0) {
            controller.enqueue(out);
            return;
          }
        }
      } catch (error) {
        wipeKey();
        await reader.cancel().catch(() => undefined);
        throw error;
      }
    },
    async cancel() {
      wipeKey();
      await reader.cancel().catch(() => undefined);
    },
  });
}

/**
 * Authenticates and decrypts `inputPath` to a private `0600` temp file at `outputPath`.
 * Removes any partial plaintext before rethrowing when the password or GCM tag is invalid.
 */
export async function decryptBackupFileToTemp(
  inputPath: string,
  outputPath: string,
  password: string,
  maxBytes?: number,
): Promise<void> {
  let fd: number | undefined;
  let key: Buffer | undefined;
  try {
    fd = openSync(inputPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    const stat = fstatSync(fd);
    if (
      !stat.isFile() ||
      stat.size < BACKUP_HEADER_BYTES + BACKUP_TAG_BYTES ||
      (maxBytes !== undefined && stat.size > maxBytes)
    ) {
      throw new BackupCryptoError("Invalid or truncated encrypted backup archive.", 400);
    }

    const header = Buffer.alloc(BACKUP_HEADER_BYTES);
    const tag = Buffer.alloc(BACKUP_TAG_BYTES);
    if (
      readSync(fd, header, 0, header.length, 0) !== header.length ||
      !hasEncryptedBackupHeader(header) ||
      readSync(fd, tag, 0, tag.length, stat.size - BACKUP_TAG_BYTES) !== tag.length
    ) {
      throw new BackupCryptoError("This is not a supported encrypted Althius backup.", 400);
    }

    const salt = header.subarray(BACKUP_MAGIC.length, BACKUP_MAGIC.length + BACKUP_SALT_BYTES);
    const iv = header.subarray(BACKUP_MAGIC.length + BACKUP_SALT_BYTES, BACKUP_HEADER_BYTES);
    try {
      const derived = await deriveBackupKey(password, salt);
      key = derived.key;
    } catch {
      throw new BackupCryptoError(BACKUP_DECRYPT_FAILED_MESSAGE, 400);
    }

    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(header);
    decipher.setAuthTag(tag);

    const payloadEnd = stat.size - BACKUP_TAG_BYTES - 1;
    const output = createWriteStream(outputPath, { flags: "wx", mode: 0o600 });
    const source =
      payloadEnd >= BACKUP_HEADER_BYTES
        ? createReadStream(inputPath, {
            fd,
            autoClose: false,
            start: BACKUP_HEADER_BYTES,
            end: payloadEnd,
          })
        : createEmptyReadable();

    try {
      await pipeline(source, decipher, output);
    } catch {
      await waitClosed(output);
      await rm(outputPath, { force: true }).catch(() => undefined);
      throw new BackupCryptoError(BACKUP_DECRYPT_FAILED_MESSAGE, 400);
    }
  } finally {
    key?.fill(0);
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Already closed.
      }
    }
  }
}

async function* emptyChunks(): AsyncGenerator<Buffer> {
  // Intentionally yields no chunks for zero-byte ciphertext streams.
}

function createEmptyReadable() {
  return Readable.from(emptyChunks());
}

function waitClosed(
  stream: NodeJS.EventEmitter & { closed?: boolean; destroy: () => void },
): Promise<void> {
  if (stream.closed) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => resolve();
    stream.once("close", done);
    stream.destroy();
  });
}

function tokenDigest(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

interface StoredKeyEntry {
  key: Buffer;
  salt: Buffer;
  expiresAt: number;
}

/**
 * Holds derived backup keys in process memory only until the single-use export token is consumed
 * or expires, wiping keys on consumption, expiry, or replacement.
 */
export class AccountBackupKeyStore {
  private readonly entries = new Map<string, StoredKeyEntry>();
  private readonly now: () => number;
  private readonly ttlMs: number;

  constructor(options?: { now?: () => number; ttlMs?: number }) {
    this.now = options?.now ?? (() => Date.now());
    this.ttlMs = Math.min(options?.ttlMs ?? ACCOUNT_BACKUP_KEY_TTL_MS, ACCOUNT_BACKUP_KEY_TTL_MS);
  }

  set(token: string, derived: DerivedBackupKey): void {
    this.sweepExpired();
    const digest = tokenDigest(token);
    const existing = this.entries.get(digest);
    if (existing) {
      existing.key.fill(0);
      this.entries.delete(digest);
    }
    this.entries.set(digest, {
      key: derived.key,
      salt: derived.salt,
      expiresAt: this.now() + this.ttlMs,
    });
  }

  has(token: string): boolean {
    this.sweepExpired();
    return this.entries.has(tokenDigest(token));
  }

  consume(token: string): DerivedBackupKey | null {
    this.sweepExpired();
    if (!token) return null;
    const digest = tokenDigest(token);
    const entry = this.entries.get(digest);
    if (!entry) return null;
    this.entries.delete(digest);
    if (entry.expiresAt <= this.now()) {
      entry.key.fill(0);
      return null;
    }
    return { key: entry.key, salt: entry.salt };
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      entry.key.fill(0);
    }
    this.entries.clear();
  }

  private sweepExpired(): void {
    const current = this.now();
    for (const [digest, entry] of this.entries) {
      if (entry.expiresAt <= current) {
        entry.key.fill(0);
        this.entries.delete(digest);
      }
    }
  }
}

export function decodeBackupPasswordHeader(rawHeader: string | undefined): string | undefined {
  if (!rawHeader) return undefined;
  const trimmed = rawHeader.trim();
  if (!trimmed) return undefined;
  try {
    return Buffer.from(trimmed, "base64").toString("utf8");
  } catch {
    return undefined;
  }
}
