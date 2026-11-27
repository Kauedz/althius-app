import type { CnpjPartnerRow } from "@althius/db";
import { codeDescriptionOfRow, csvFields, legalNatureOfRow, partnerOfRow } from "./cnpj-base.js";
import { zipLines } from "./cnpj-import.js";

const SHARE_TOKEN = "YggdBLfdninEJX9";
const WEBDAV = "https://arquivos.receitafederal.gov.br/public.php/webdav/";
const AUTHORIZATION = `Basic ${Buffer.from(`${SHARE_TOKEN}:`).toString("base64")}`;
const BATCH = 2000;
const PARTS = Array.from({ length: 10 }, (_, index) => index);
const ATTEMPTS = 6;
const RETRY_AFTER_MS = 30_000;

const FILES = {
  naturezas: "Naturezas.zip",
  qualificacoes: "Qualificacoes.zip",
  empresas: PARTS.map((part) => `Empresas${part}.zip`),
  socios: PARTS.map((part) => `Socios${part}.zip`),
};

/** How far each Socios file got: rows already stored, and whether the file was read to the end. */
export type PartnerFileProgress = Record<string, { rows: number; done: boolean }>;

/** Some Socios files still failed after every attempt; the others are stored and recorded. */
export class PartnerFilesPendingError extends Error {
  constructor(readonly files: string[]) {
    super(`Socios files still to load: ${files.join(", ")}`);
    this.name = "PartnerFilesPendingError";
  }
}

export type CnpjExtrasWrites = {
  truncatePartners(): Promise<void>;
  /**
   * Resumable partner loading. `read` gives the progress saved by an earlier run (null: none, so the
   * table is cleared and every file is read); `insert` stores a batch and the new progress together,
   * so a run that stops mid-file resumes at the first row it had not stored, with no duplicates.
   */
  partnerProgress?: {
    read(): Promise<PartnerFileProgress | null>;
    insert(rows: CnpjPartnerRow[], progress: PartnerFileProgress): Promise<unknown>;
  };
  natures(rows: { code: string; description: string }[]): Promise<unknown>;
  qualifications(rows: { code: string; description: string }[]): Promise<unknown>;
  legalNatures(rows: { root: string; code: string }[]): Promise<unknown>;
  partners(rows: CnpjPartnerRow[]): Promise<unknown>;
};

/**
 * Reads the files the monthly establishment import skips: natureza jurídica, partner qualifications,
 * the nature of every company, and every sócio. Streams each ZIP so the files never sit on disk.
 */
export async function importCnpjExtras(options: {
  writes: CnpjExtrasWrites;
  month: string;
  fetcher?: typeof fetch;
  retryAfterMs?: number;
  log?: (message: string) => void;
  /** `partners` skips the Empresas files when natureza jurídica is already loaded. */
  stage?: "all" | "partners";
}): Promise<{ legalNatures: number; partners: number }> {
  const fetcher = options.fetcher ?? fetch;
  const log = options.log ?? (() => {});
  const retryAfterMs = options.retryAfterMs ?? RETRY_AFTER_MS;
  const month = options.month;

  async function* lines(file: string): AsyncGenerator<string[]> {
    const response = await fetcher(`${WEBDAV}${month}/${file}`, {
      headers: { authorization: AUTHORIZATION },
    });
    if (!response.ok || !response.body) {
      throw new Error(`The Federal Revenue answered ${response.status} for ${month}/${file}.`);
    }
    for await (const line of zipLines(response.body as unknown as AsyncIterable<Uint8Array>)) {
      yield csvFields(line);
    }
  }

  async function load<T>(
    files: string[],
    read: (fields: string[]) => T | null,
    write: (rows: T[]) => Promise<unknown>,
  ): Promise<number> {
    let count = 0;
    for (const file of files) {
      for (let attempt = 1; ; attempt += 1) {
        let inFile = 0;
        try {
          let batch: T[] = [];
          for await (const fields of lines(file)) {
            const row = read(fields);
            if (!row) continue;
            batch.push(row);
            if (batch.length >= BATCH) {
              await write(batch);
              inFile += batch.length;
              batch = [];
            }
          }
          await write(batch);
          inFile += batch.length;
          count += inFile;
          break;
        } catch (error) {
          if (
            attempt >= ATTEMPTS ||
            (error as Error).message.startsWith("The Federal Revenue answered")
          ) {
            throw error;
          }
          log(
            `${file}: trying again (${attempt}/${ATTEMPTS - 1}) after ${(error as Error).message}`,
          );
          await new Promise((resolve) => setTimeout(resolve, retryAfterMs * attempt));
        }
      }
      log(`${file}: ${count.toLocaleString("pt-BR")}`);
    }
    return count;
  }

  /**
   * Every Socios file, each resumable: a file read to the end is never read again, a file that
   * stopped resumes after the rows it stored, and a file that still fails after every attempt is
   * left for a later run while the next files load.
   */
  async function loadPartners(): Promise<number> {
    const tracked = options.writes.partnerProgress;
    if (!tracked) {
      await options.writes.truncatePartners();
      return load(FILES.socios, partnerOfRow, (rows) => options.writes.partners(rows));
    }
    const saved = await tracked.read();
    const progress: PartnerFileProgress = saved ? { ...saved } : {};
    if (!saved) {
      await options.writes.truncatePartners();
      await tracked.insert([], progress);
    }
    const pending: string[] = [];
    for (const file of FILES.socios) {
      if (progress[file]?.done) {
        log(`${file}: already loaded (${(progress[file]?.rows ?? 0).toLocaleString("pt-BR")})`);
        continue;
      }
      let loaded = false;
      for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
        const skip = progress[file]?.rows ?? 0;
        let seen = 0;
        let stored = skip;
        try {
          let batch: CnpjPartnerRow[] = [];
          const flush = async (done: boolean) => {
            const next = { ...progress, [file]: { rows: stored + batch.length, done } };
            await tracked.insert(batch, next);
            stored += batch.length;
            batch = [];
            Object.assign(progress, next);
          };
          for await (const fields of lines(file)) {
            const row = partnerOfRow(fields);
            if (!row) continue;
            seen += 1;
            if (seen <= skip) continue;
            batch.push(row);
            if (batch.length >= BATCH) await flush(false);
          }
          await flush(true);
          loaded = true;
          break;
        } catch (error) {
          const message = (error as Error).message;
          if (attempt >= ATTEMPTS || message.startsWith("The Federal Revenue answered")) {
            log(
              `${file}: left for a later run after ${attempt} attempt(s) (${message}); ${stored.toLocaleString("pt-BR")} rows kept`,
            );
            break;
          }
          log(
            `${file}: trying again (${attempt}/${ATTEMPTS - 1}) from row ${stored.toLocaleString("pt-BR")} after ${message}`,
          );
          await new Promise((resolve) => setTimeout(resolve, retryAfterMs * attempt));
        }
      }
      if (loaded) log(`${file}: ${(progress[file]?.rows ?? 0).toLocaleString("pt-BR")} rows`);
      else pending.push(file);
    }
    const total = Object.values(progress).reduce((sum, file) => sum + file.rows, 0);
    if (pending.length > 0) throw new PartnerFilesPendingError(pending);
    return total;
  }

  if (options.stage === "partners") {
    const partners = await loadPartners();
    return { legalNatures: 0, partners };
  }

  await load([FILES.naturezas], codeDescriptionOfRow, (rows) => options.writes.natures(rows));
  await load([FILES.qualificacoes], codeDescriptionOfRow, (rows) =>
    options.writes.qualifications(rows),
  );
  const legalNatures = await load(FILES.empresas, legalNatureOfRow, (rows) =>
    options.writes.legalNatures(rows),
  );
  const partners = await loadPartners();
  return { legalNatures, partners };
}
