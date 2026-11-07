import {
  cityOfRow,
  companyOfRow,
  csvFields,
  establishmentOfRow,
  simplesOfRow,
} from "@althius/adapters";
import type { CnpjCompanyRow, CnpjEstablishmentRow } from "@althius/db";
import { Unzip, UnzipInflate } from "fflate";

/** The Federal Revenue's public share of its open CNPJ data, read over WebDAV without an account. */
const SHARE_TOKEN = "YggdBLfdninEJX9";
const WEBDAV = "https://arquivos.receitafederal.gov.br/public.php/webdav/";
const AUTHORIZATION = `Basic ${Buffer.from(`${SHARE_TOKEN}:`).toString("base64")}`;

/** Rows written per statement. */
const BATCH = 2000;
/** Each kind of file is published in ten parts. */
const PARTS = Array.from({ length: 10 }, (_, index) => index);

/** The months the share publishes, oldest first, from its WebDAV listing. */
export function monthsOf(listing: string): string[] {
  return [...listing.matchAll(/\/public\.php\/webdav\/(\d{4}-\d{2})\/</g)]
    .map((match) => match[1] as string)
    .sort();
}

/**
 * The lines of every file in a ZIP archive read as it downloads: the files are unpacked a chunk at a time and decoded
 * from Latin-1, as the Federal Revenue writes them, so a file of gigabytes never sits in memory.
 */
export async function* zipLines(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const ready: string[] = [];
  let failure: unknown;
  const unzip = new Unzip((file) => {
    const decoder = new TextDecoder("latin1");
    let rest = "";
    file.ondata = (error, data, final) => {
      if (error) {
        failure = error;
        return;
      }
      const lines = (rest + decoder.decode(data, { stream: !final })).split(/\r?\n/);
      rest = final ? "" : (lines.pop() ?? "");
      for (const line of lines) if (line) ready.push(line);
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for await (const chunk of chunks) {
    unzip.push(chunk);
    if (failure) throw failure;
    yield* ready.splice(0);
  }
  unzip.push(new Uint8Array(0), true);
  if (failure) throw failure;
  yield* ready.splice(0);
}

/** Where the import writes: the database functions, passed in so the import can be run against anything. */
export type CnpjImportWrites = {
  start(month: string, states: string[]): Promise<string>;
  finish(id: string, rows: number): Promise<void>;
  cities(rows: { code: string; name: string; nameKey: string }[]): Promise<unknown>;
  establishments(rows: CnpjEstablishmentRow[]): Promise<unknown>;
  companies(rows: CnpjCompanyRow[]): Promise<unknown>;
  simples(rows: { root: string; simples: boolean; mei: boolean }[]): Promise<unknown>;
};

/**
 * Imports one month of the Federal Revenue's open CNPJ data: the municipalities, the active establishments (of the
 * states asked for, or all of Brazil), the companies those establishments belong to, and Simples and MEI. Partners are
 * never read. Running it again for a later month brings every row up to date.
 */
export async function importCnpjBase(options: {
  writes: CnpjImportWrites;
  fetcher?: typeof fetch;
  month?: string | undefined;
  states?: string[] | undefined;
  log?: (message: string) => void;
}): Promise<{ month: string; establishments: number }> {
  const fetcher = options.fetcher ?? fetch;
  const log = options.log ?? (() => {});
  const states = (options.states ?? []).map((state) => state.trim().toUpperCase()).filter(Boolean);
  const wanted = new Set(states);
  const month = options.month ?? (await latestMonth(fetcher));
  const id = await options.writes.start(month, states);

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
      let batch: T[] = [];
      for await (const fields of lines(file)) {
        const row = read(fields);
        if (!row) continue;
        batch.push(row);
        if (batch.length >= BATCH) {
          await write(batch);
          count += batch.length;
          batch = [];
        }
      }
      await write(batch);
      count += batch.length;
      log(`${file}: ${count.toLocaleString("pt-BR")}`);
    }
    return count;
  }

  await load(["Municipios.zip"], cityOfRow, (rows) => options.writes.cities(rows));
  const establishments = await load(
    PARTS.map((part) => `Estabelecimentos${part}.zip`),
    (fields) => establishmentOfRow(fields, wanted),
    (rows) => options.writes.establishments(rows),
  );
  await load(
    PARTS.map((part) => `Empresas${part}.zip`),
    companyOfRow,
    (rows) => options.writes.companies(rows),
  );
  await load(["Simples.zip"], simplesOfRow, (rows) => options.writes.simples(rows));
  await options.writes.finish(id, establishments);
  return { month, establishments };
}

async function latestMonth(fetcher: typeof fetch): Promise<string> {
  const response = await fetcher(WEBDAV, {
    method: "PROPFIND",
    headers: { authorization: AUTHORIZATION, depth: "1" },
  });
  if (!response.ok) throw new Error(`The Federal Revenue answered ${response.status}.`);
  const month = monthsOf(await response.text()).at(-1);
  if (!month) throw new Error("The Federal Revenue lists no month of CNPJ data.");
  return month;
}
