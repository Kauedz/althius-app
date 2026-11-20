/**
 * The larger metropolitan regions of Brazil: the core city and the neighbors a search may widen to when the city alone
 * does not have enough companies. Neighbors are listed nearest and largest first, as "Name - UF".
 */
export type MetroRegion = { name: string; core: string; neighbors: string[] };

export const METRO_REGIONS: readonly MetroRegion[] = [
  {
    name: "Grande São Paulo",
    core: "São Paulo - SP",
    neighbors: [
      "Guarulhos - SP",
      "Osasco - SP",
      "Santo André - SP",
      "São Bernardo do Campo - SP",
      "São Caetano do Sul - SP",
      "Barueri - SP",
      "Diadema - SP",
      "Taboão da Serra - SP",
      "Carapicuíba - SP",
      "Mauá - SP",
      "Cotia - SP",
      "Mogi das Cruzes - SP",
    ],
  },
  {
    name: "Grande Rio",
    core: "Rio de Janeiro - RJ",
    neighbors: [
      "Niterói - RJ",
      "Duque de Caxias - RJ",
      "Nova Iguaçu - RJ",
      "São Gonçalo - RJ",
      "São João de Meriti - RJ",
      "Belford Roxo - RJ",
      "Nilópolis - RJ",
      "Maricá - RJ",
    ],
  },
  {
    name: "Grande BH",
    core: "Belo Horizonte - MG",
    neighbors: [
      "Contagem - MG",
      "Betim - MG",
      "Nova Lima - MG",
      "Santa Luzia - MG",
      "Ribeirão das Neves - MG",
      "Sabará - MG",
      "Vespasiano - MG",
    ],
  },
  {
    name: "Grande Curitiba",
    core: "Curitiba - PR",
    neighbors: [
      "São José dos Pinhais - PR",
      "Colombo - PR",
      "Araucária - PR",
      "Pinhais - PR",
      "Campo Largo - PR",
      "Almirante Tamandaré - PR",
    ],
  },
  {
    name: "Grande Porto Alegre",
    core: "Porto Alegre - RS",
    neighbors: [
      "Canoas - RS",
      "Gravataí - RS",
      "Novo Hamburgo - RS",
      "São Leopoldo - RS",
      "Viamão - RS",
      "Cachoeirinha - RS",
      "Alvorada - RS",
    ],
  },
  {
    name: "Região de Campinas",
    core: "Campinas - SP",
    neighbors: [
      "Valinhos - SP",
      "Vinhedo - SP",
      "Paulínia - SP",
      "Hortolândia - SP",
      "Sumaré - SP",
      "Indaiatuba - SP",
      "Americana - SP",
    ],
  },
  {
    name: "Baixada Santista",
    core: "Santos - SP",
    neighbors: ["São Vicente - SP", "Guarujá - SP", "Praia Grande - SP", "Cubatão - SP"],
  },
  {
    name: "Grande Salvador",
    core: "Salvador - BA",
    neighbors: ["Lauro de Freitas - BA", "Camaçari - BA", "Simões Filho - BA", "Candeias - BA"],
  },
  {
    name: "Grande Recife",
    core: "Recife - PE",
    neighbors: [
      "Jaboatão dos Guararapes - PE",
      "Olinda - PE",
      "Paulista - PE",
      "Camaragibe - PE",
      "Cabo de Santo Agostinho - PE",
    ],
  },
  {
    name: "Grande Fortaleza",
    core: "Fortaleza - CE",
    neighbors: [
      "Caucaia - CE",
      "Maracanaú - CE",
      "Eusébio - CE",
      "Maranguape - CE",
      "Aquiraz - CE",
    ],
  },
  {
    name: "Grande Goiânia",
    core: "Goiânia - GO",
    neighbors: [
      "Aparecida de Goiânia - GO",
      "Senador Canedo - GO",
      "Trindade - GO",
      "Goianira - GO",
    ],
  },
  {
    name: "Grande Florianópolis",
    core: "Florianópolis - SC",
    neighbors: ["São José - SC", "Palhoça - SC", "Biguaçu - SC", "Santo Amaro da Imperatriz - SC"],
  },
  {
    name: "Grande Vitória",
    core: "Vitória - ES",
    neighbors: ["Vila Velha - ES", "Serra - ES", "Cariacica - ES", "Viana - ES"],
  },
  {
    name: "Grande Belém",
    core: "Belém - PA",
    neighbors: ["Ananindeua - PA", "Marituba - PA", "Benevides - PA"],
  },
  {
    name: "Entorno do DF",
    core: "Brasília - DF",
    neighbors: [
      "Valparaíso de Goiás - GO",
      "Águas Lindas de Goiás - GO",
      "Luziânia - GO",
      "Formosa - GO",
    ],
  },
];

const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** The name of a city without its state, folded: "São Paulo - SP" and "sao paulo" are the same. */
const cityKey = (city: string) => fold(city.split(/\s+-\s+|,|\//)[0] ?? city);

const CITY_STATES: Record<string, { city: string; state: string }> = {
  rio: { city: "Rio de Janeiro", state: "RJ" },
  "rio de janeiro": { city: "Rio de Janeiro", state: "RJ" },
  "sao paulo": { city: "São Paulo", state: "SP" },
  "belo horizonte": { city: "Belo Horizonte", state: "MG" },
  curitiba: { city: "Curitiba", state: "PR" },
  "porto alegre": { city: "Porto Alegre", state: "RS" },
  campinas: { city: "Campinas", state: "SP" },
  santos: { city: "Santos", state: "SP" },
  salvador: { city: "Salvador", state: "BA" },
  recife: { city: "Recife", state: "PE" },
  fortaleza: { city: "Fortaleza", state: "CE" },
  goiania: { city: "Goiânia", state: "GO" },
  florianopolis: { city: "Florianópolis", state: "SC" },
  vitoria: { city: "Vitória", state: "ES" },
  belem: { city: "Belém", state: "PA" },
  brasilia: { city: "Brasília", state: "DF" },
  df: { city: "Brasília", state: "DF" },
  natal: { city: "Natal", state: "RN" },
  "joao pessoa": { city: "João Pessoa", state: "PB" },
  maceio: { city: "Maceió", state: "AL" },
  aracaju: { city: "Aracaju", state: "SE" },
  teresina: { city: "Teresina", state: "PI" },
  "sao luis": { city: "São Luís", state: "MA" },
  manaus: { city: "Manaus", state: "AM" },
  macapa: { city: "Macapá", state: "AP" },
  "boa vista": { city: "Boa Vista", state: "RR" },
  "rio branco": { city: "Rio Branco", state: "AC" },
  "porto velho": { city: "Porto Velho", state: "RO" },
  cuiaba: { city: "Cuiabá", state: "MT" },
  "campo grande": { city: "Campo Grande", state: "MS" },
  palmas: { city: "Palmas", state: "TO" },
};

export function metroPlaceOf(raw: string | undefined): { city: string; state: string } | undefined {
  if (!raw) return undefined;
  const rawFolded = fold(raw);
  const byName = METRO_REGIONS.find((region) => fold(region.name) === rawFolded);
  if (byName) return corePlaceOf(byName);
  if (!/^(greater|grande|regiao metropolitana|regiao|metro|baixada|entorno)\b/.test(rawFolded)) {
    return undefined;
  }

  const folded = rawFolded
    .replace(/^(greater|grande)\s+/, "")
    .replace(/^regiao metropolitana (de|da|do)\s+/, "")
    .replace(/^regiao (de|da|do)\s+/, "")
    .replace(/^metro (de|da|do)\s+/, "");
  const key = folded.replace(/\s+[a-z]{2}$/, "");
  const byCore = METRO_REGIONS.find((region) => cityKey(region.core) === key);
  return byCore ? corePlaceOf(byCore) : CITY_STATES[key];
}

function corePlaceOf(region: MetroRegion): { city: string; state: string } | undefined {
  const [city, state] = region.core.split(/\s+-\s+/);
  return city && state ? { city, state } : undefined;
}

/** The metropolitan region whose core is this city ("São Paulo - SP", "São Paulo"), if it has one. */
export function metroRegionOf(city: string | undefined, state?: string): MetroRegion | undefined {
  if (!city) return undefined;
  const key = cityKey(city);
  const uf = (city.match(/-\s*([A-Za-z]{2})\s*$/)?.[1] ?? state)?.toUpperCase();
  return METRO_REGIONS.find(
    (region) => cityKey(region.core) === key && (!uf || region.core.endsWith(`- ${uf}`)),
  );
}
