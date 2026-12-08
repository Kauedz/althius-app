import { Unzip, UnzipInflate } from "fflate";

/** Comma-separated CSV fields, including quoted values. */
export function cepCsvFields(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      fields.push(field);
      field = "";
    } else {
      field += char;
    }
  }
  fields.push(field);
  return fields;
}

async function* zipLinesUtf8(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const ready: string[] = [];
  let failure: unknown;
  const unzip = new Unzip((file) => {
    const decoder = new TextDecoder("utf-8");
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

/** MIT CSV of CEP centroids, derived from Base dos Dados `br_bd_diretorios_brasil.cep`. */
export const CEP_GEO_URL =
  "https://github.com/polvoazul/CEPS-Brasil/releases/download/2026-02/ceps-20260227.csv.zip";
export const CEP_GEO_SOURCE =
  "basedosdados:br_bd_diretorios_brasil.cep / polvoazul/CEPS-Brasil 2026-02";
export const CEP_GEO_PERIOD = "2026-02";

export type CepGeoRow = {
  cep: string;
  lat: number;
  lng: number;
  city: string | null;
  state: string | null;
  source: string;
};

/**
 * One data line of the CEPS-Brasil CSV (`cep,logradouro,localidade,id_municipio,nome_municipio,sigla_uf,lat,lon`).
 * The first CEP of a code wins when the file repeats a CEP (street rows share a centroid later averaged by us).
 */
export function cepGeoRowOf(fields: string[], header: string[]): CepGeoRow | null {
  const index = (name: string) => header.findIndex((item) => item.trim().toLowerCase() === name);
  const cepIdx = index("cep");
  const latIdx = index("lat");
  const lngIdx = ["lon", "lng", "longitude"].map(index).find((i) => i >= 0) ?? -1;
  const cityIdx = ["nome_municipio", "city", "municipio"].map(index).find((i) => i >= 0) ?? -1;
  const stateIdx = ["sigla_uf", "uf", "state"].map(index).find((i) => i >= 0) ?? -1;
  if (cepIdx < 0 || latIdx < 0 || lngIdx < 0) return null;
  const cep = (fields[cepIdx] ?? "").replace(/\D/g, "");
  if (cep.length !== 8) return null;
  const lat = Number(fields[latIdx]);
  const lng = Number(fields[lngIdx]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -35 || lat > 6 || lng < -75 || lng > -30) return null;
  return {
    cep,
    lat,
    lng,
    city: fields[cityIdx]?.trim() || null,
    state: (fields[stateIdx] ?? "").trim().toUpperCase() || null,
    source: CEP_GEO_SOURCE,
  };
}

const BATCH = 2000;

/**
 * Streams the public CEP centroid CSV into the database. Repeated CEPs keep the last coordinates in the batch
 * and are upserted, so a CEP with several streets ends as one point (the last in the file, typically nearby).
 */
export async function importCepGeo(options: {
  fetcher?: typeof fetch;
  url?: string;
  log?: (message: string) => void;
  writes: { upsert: (rows: CepGeoRow[]) => Promise<number | undefined> };
}): Promise<{ rows: number; period: string }> {
  const fetcher = options.fetcher ?? fetch;
  const log = options.log ?? (() => {});
  const url = options.url ?? CEP_GEO_URL;
  const response = await fetcher(url);
  if (!response.ok || !response.body) {
    throw new Error(`CEP dataset answered ${response.status}`);
  }
  let header: string[] | undefined;
  let batch: CepGeoRow[] = [];
  let rows = 0;
  const seen = new Set<string>();
  const flush = async () => {
    if (batch.length === 0) return;
    await options.writes.upsert(batch);
    rows += batch.length;
    batch = [];
  };
  for await (const line of zipLinesUtf8(response.body as unknown as AsyncIterable<Uint8Array>)) {
    const fields = cepCsvFields(line);
    if (!header) {
      header = fields.map((item) => item.trim());
      continue;
    }
    const row = cepGeoRowOf(fields, header);
    if (!row) continue;
    if (seen.has(row.cep)) continue;
    seen.add(row.cep);
    batch.push(row);
    if (batch.length >= BATCH) {
      await flush();
      if (rows % 100_000 === 0) log(`cep geo: ${rows} centroids`);
    }
  }
  await flush();
  log(`cep geo: ${rows} centroids`);
  return { rows, period: CEP_GEO_PERIOD };
}
