import { foldKey } from "./cnpj-base.js";
import { startPublicDatasetImport, finishPublicDatasetImport, upsertCnpjCityGeo, type PrismaClient } from "@althius/db";

const MUNICIPIOS_URL =
  "https://raw.githubusercontent.com/kelvins/municipios-brasileiros/main/csv/municipios.csv";
const ESTADOS_URL =
  "https://raw.githubusercontent.com/kelvins/municipios-brasileiros/main/csv/estados.csv";

type IbgeCity = { ibgeCode: string; nameKey: string; state: string; lat: number; lng: number };

function parseCsv(text: string): string[][] {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(","));
}

export async function loadIbgeCities(fetcher: typeof fetch): Promise<IbgeCity[]> {
  const [estadosText, municipiosText] = await Promise.all([
    fetcher(ESTADOS_URL).then((response) => {
      if (!response.ok) throw new Error(`IBGE estados answered ${response.status}`);
      return response.text();
    }),
    fetcher(MUNICIPIOS_URL).then((response) => {
      if (!response.ok) throw new Error(`IBGE municipios answered ${response.status}`);
      return response.text();
    }),
  ]);
  const estadosRows = parseCsv(estadosText);
  const estadosHeader = estadosRows[0] ?? [];
  const ufIdx = estadosHeader.indexOf("uf");
  const codigoUfIdx = estadosHeader.indexOf("codigo_uf");
  const ufByCode = new Map<string, string>();
  for (const row of estadosRows.slice(1)) {
    ufByCode.set(row[codigoUfIdx] ?? "", (row[ufIdx] ?? "").toUpperCase());
  }
  const cityRows = parseCsv(municipiosText);
  const header = cityRows[0] ?? [];
  const col = (name: string) => header.indexOf(name);
  const cities: IbgeCity[] = [];
  for (const row of cityRows.slice(1)) {
    const state = ufByCode.get(row[col("codigo_uf")] ?? "") ?? "";
    const lat = Number(row[col("latitude")]);
    const lng = Number(row[col("longitude")]);
    const name = row[col("nome")] ?? "";
    const ibgeCode = row[col("codigo_ibge")] ?? "";
    if (!state || !name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    cities.push({ ibgeCode, nameKey: foldKey(name), state, lat, lng });
  }
  return cities;
}

/**
 * Maps each Receita municipality code to IBGE coordinates by folded name and the state most used for that code.
 */
export async function importCnpjCityGeo(options: {
  prisma: PrismaClient;
  fetcher?: typeof fetch;
  log?: (message: string) => void;
}): Promise<number> {
  const fetcher = options.fetcher ?? fetch;
  const log = options.log ?? (() => {});
  const cities = await loadIbgeCities(fetcher);
  const byKey = new Map(cities.map((city) => [`${city.state}:${city.nameKey}`, city]));
  const rows = await options.prisma.$queryRaw<{ code: string; state: string; nameKey: string }[]>`
    SELECT c."code", mode() WITHIN GROUP (ORDER BY e."state") AS "state", c."nameKey"
    FROM "cnpj_cities" c
    JOIN "cnpj_establishments" e ON e."cityCode" = c."code"
    GROUP BY c."code", c."nameKey"`;
  const mapped = [];
  for (const row of rows) {
    const ibge = byKey.get(`${row.state}:${row.nameKey}`);
    if (!ibge) continue;
    mapped.push({
      code: row.code,
      state: row.state,
      ibgeCode: ibge.ibgeCode,
      lat: ibge.lat,
      lng: ibge.lng,
    });
  }
  const id = await startPublicDatasetImport(options.prisma, "city-geo", "ibge");
  const batch = 1000;
  for (let index = 0; index < mapped.length; index += batch) {
    await upsertCnpjCityGeo(options.prisma, mapped.slice(index, index + batch));
  }
  await finishPublicDatasetImport(options.prisma, id, mapped.length);
  log(`city geo: ${mapped.length} municipalities`);
  return mapped.length;
}
