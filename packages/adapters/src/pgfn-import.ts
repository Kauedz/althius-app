import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { csvFields } from "./cnpj-base.js";
import { zipLines } from "./cnpj-import.js";

/** Latest quarterly folder checked when the period is omitted. */
export const PGFN_BASE_URL = "https://dadosabertos.pgfn.gov.br";

export const PGFN_FILES = {
  fgts: "Dados_abertos_FGTS.zip",
  previdenciaria: "Dados_abertos_Previdenciario.zip",
  naoPrevidenciaria: "Dados_abertos_Sistema_SIDA.zip",
} as const;

export type PgfnKind = keyof typeof PGFN_FILES;

export type PgfnDebtDelta = {
  cnpj: string;
  root: string;
  fgts: number;
  previdenciaria: number;
  naoPrevidenciaria: number;
  period: string;
};

const BATCH = 2000;

/** A PGFN amount: either `52689.29` or `52.689,29`. */
export function parsePgfnAmount(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const normalized = trimmed.includes(",") ? trimmed.replace(/\./g, "").replace(",", ".") : trimmed;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : 0;
}

/** Digits of a CNPJ; CPFs (11 digits, often masked) are left out. */
export function cnpjFromPgfn(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 14) return digits;
  if (digits.length === 8) return null;
  return null;
}

export function periodOfFolder(folder: string): string {
  const match = /^(\d{4})_trimestre_0?([1-4])$/.exec(folder);
  if (!match) throw new Error(`Unexpected PGFN folder "${folder}"`);
  return `${match[1]}-T${match[2]}`;
}

/** Lists quarterly folders on the PGFN open-data host, oldest first. */
export function foldersOf(listing: string): string[] {
  return [...listing.matchAll(/href="(\d{4}_trimestre_\d{2})\/?"/gi)]
    .map((match) => match[1] as string)
    .sort();
}

const headerIndex = (header: string[], ...names: string[]) => {
  const folded = header.map((name) => name.trim().toUpperCase());
  for (const name of names) {
    const index = folded.indexOf(name);
    if (index >= 0) return index;
  }
  return -1;
};

/**
 * One inscription line of a PGFN CSV (semicolon, Latin-1). Only a person jurídica with a 14-digit CNPJ is kept.
 */
export function pgfnRowOf(
  fields: string[],
  header: string[],
  kind: PgfnKind,
  period: string,
): PgfnDebtDelta | null {
  const cnpjIdx = headerIndex(header, "CPF_CNPJ", "CPF/CNPJ");
  const tipoIdx = headerIndex(header, "TIPO_PESSOA");
  const valorIdx = headerIndex(header, "VALOR_CONSOLIDADO", "VALOR_CONSOLIDADO_TEXTO");
  if (cnpjIdx < 0 || valorIdx < 0) return null;
  if (tipoIdx >= 0 && !/jur[ií]dica/i.test(fields[tipoIdx] ?? "")) return null;
  const cnpj = cnpjFromPgfn(fields[cnpjIdx] ?? "");
  if (!cnpj) return null;
  const resolved = parsePgfnAmount(fields[valorIdx] ?? "0");
  return {
    cnpj,
    root: cnpj.slice(0, 8),
    fgts: kind === "fgts" ? resolved : 0,
    previdenciaria: kind === "previdenciaria" ? resolved : 0,
    naoPrevidenciaria: kind === "naoPrevidenciaria" ? resolved : 0,
    period,
  };
}

export type PgfnWrites = {
  truncate(): Promise<void>;
  add(rows: PgfnDebtDelta[]): Promise<unknown>;
};

/**
 * Downloads one quarter of the PGFN open data and aggregates inscriptions by CNPJ.
 * Saves each ZIP to a temp file, reads it, and deletes it, so a slow write does not hold the download open.
 */
export async function importPgfnDebts(options: {
  writes: PgfnWrites;
  fetcher?: typeof fetch;
  folder?: string;
  log?: (message: string) => void;
  /** Where each ZIP is saved while it is read; the OS temp dir by default. */
  tmpDir?: string;
}): Promise<{ period: string; rows: number; folder: string }> {
  const fetcher = options.fetcher ?? fetch;
  const log = options.log ?? (() => {});
  const folder = options.folder ?? (await latestFolder(fetcher));
  const period = periodOfFolder(folder);
  await options.writes.truncate();
  let rows = 0;
  for (const kind of Object.keys(PGFN_FILES) as PgfnKind[]) {
    const file = PGFN_FILES[kind];
    const url = `${PGFN_BASE_URL}/${folder}/${file}`;
    log(`${file}: downloading`);
    const response = await fetcher(url);
    if (!response.ok || !response.body) {
      throw new Error(`PGFN answered ${response.status} for ${folder}/${file}`);
    }
    // Saved to disk first: SIDA is over a gigabyte and the server closes a connection held open
    // for about an hour while the rows are written.
    const dir = await mkdtemp(join(options.tmpDir ?? tmpdir(), "pgfn-"));
    const zipPath = join(dir, file);
    try {
      await pipeline(
        Readable.fromWeb(response.body as unknown as WebReadableStream<Uint8Array>),
        createWriteStream(zipPath),
      );
      log(`${file}: downloaded`);
      let header: string[] | null = null;
      let batch: PgfnDebtDelta[] = [];
      let inFile = 0;
      for await (const line of zipLines(createReadStream(zipPath) as AsyncIterable<Uint8Array>)) {
        const fields = csvFields(line);
        if (!header) {
          header = fields;
          continue;
        }
        const row = pgfnRowOf(fields, header, kind, period);
        if (!row) continue;
        batch.push(row);
        if (batch.length >= BATCH) {
          await options.writes.add(batch);
          inFile += batch.length;
          batch = [];
        }
      }
      await options.writes.add(batch);
      inFile += batch.length;
      rows += inFile;
      log(`${file}: ${inFile.toLocaleString("pt-BR")} inscriptions`);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  return { period, rows, folder };
}

export async function latestFolder(fetcher: typeof fetch): Promise<string> {
  const response = await fetcher(`${PGFN_BASE_URL}/`);
  if (!response.ok) throw new Error(`PGFN answered ${response.status}`);
  const folder = foldersOf(await response.text()).at(-1);
  if (!folder) throw new Error("PGFN lists no quarterly folder.");
  return folder;
}
