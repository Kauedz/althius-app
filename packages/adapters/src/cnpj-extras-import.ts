import type { CnpjPartnerRow } from "@althius/db";
import {
  codeDescriptionOfRow,
  csvFields,
  legalNatureOfRow,
  partnerOfRow,
} from "./cnpj-base.js";
import { zipLines } from "./cnpj-import.js";

const SHARE_TOKEN = "YggdBLfdninEJX9";
const WEBDAV = "https://arquivos.receitafederal.gov.br/public.php/webdav/";
const AUTHORIZATION = `Basic ${Buffer.from(`${SHARE_TOKEN}:`).toString("base64")}`;
const BATCH = 2000;
const PARTS = Array.from({ length: 10 }, (_, index) => index);
const ATTEMPTS = 4;
const RETRY_AFTER_MS = 30_000;

const FILES = {
  naturezas: "Naturezas.zip",
  qualificacoes: "Qualificacoes.zip",
  empresas: PARTS.map((part) => `Empresas${part}.zip`),
  socios: PARTS.map((part) => `Socios${part}.zip`),
};

export type CnpjExtrasWrites = {
  truncatePartners(): Promise<void>;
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
          log(`${file}: trying again (${attempt}/${ATTEMPTS - 1}) after ${(error as Error).message}`);
          await new Promise((resolve) => setTimeout(resolve, retryAfterMs * attempt));
        }
      }
      log(`${file}: ${count.toLocaleString("pt-BR")}`);
    }
    return count;
  }

  if (options.stage === "partners") {
    await options.writes.truncatePartners();
    const partners = await load(FILES.socios, partnerOfRow, (rows) => options.writes.partners(rows));
    return { legalNatures: 0, partners };
  }

  await load([FILES.naturezas], codeDescriptionOfRow, (rows) => options.writes.natures(rows));
  await load([FILES.qualificacoes], codeDescriptionOfRow, (rows) =>
    options.writes.qualifications(rows),
  );
  const legalNatures = await load(FILES.empresas, legalNatureOfRow, (rows) =>
    options.writes.legalNatures(rows),
  );
  await options.writes.truncatePartners();
  const partners = await load(FILES.socios, partnerOfRow, (rows) => options.writes.partners(rows));
  return { legalNatures, partners };
}
