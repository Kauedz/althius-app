# Descoberta company-base API

Stable backend contract for the Descoberta frontend (filter panel, list, map, radar). The frontend is built separately; this document is the contract that UI should code against.

Authentication, transport and field names below are what production serves. There is no separate REST surface: the procedures are oRPC, like the rest of Althius.

## Transport

- Base path: `POST /rpc/<procedure>`
- Body: JSON envelope `{ "json": <input> }`. A procedure with no input still accepts `{ "json": {} }`.
- Success body: `{ "json": <output> }`. Errors use the oRPC error shape (`UNAUTHORIZED`, `BAD_REQUEST`, …).
- Auth: the same signed-in workspace session as the other `/rpc` calls (session cookie). Send `x-althius-space-id` with the active workspace, as the web client already does.
- These procedures do not charge platform credits. They only read the preloaded company base (Receita, PGFN, enrichment, geo).
- Live signals (job posts, ads, news, …) are **not** applied here. Use `discovery.createRound` / `discovery.runRound` for signal searches.

Procedures:

| Procedure | Path |
| --- | --- |
| Filter catalog | `POST /rpc/descoberta/catalog` |
| Field options | `POST /rpc/descoberta/options` |
| Search (list) | `POST /rpc/descoberta/search` |
| Map aggregates | `POST /rpc/descoberta/mapAggregates` |
| Map points | `POST /rpc/descoberta/mapPoints` |
| Radar | `POST /rpc/descoberta/radar` |
| Geo coverage | `POST /rpc/descoberta/geoCoverage` |
| Route corridor | `POST /rpc/descoberta/corridor` |
| List quota | `POST /rpc/descoberta/listQuota` |
| Add to list | `POST /rpc/descoberta/addToList` |

The TypeScript types live in `@althius/contracts` (`CompanyBaseFilterSchema`, `Descoberta*Input` / `*Output`). Prefer generating the client from `appContract` rather than hand-writing paths.

## Filter catalog — `descoberta/catalog`

Input: none (`{ "json": {} }`).

Output:

```json
{
  "groups": [
    {
      "id": "activity",
      "label": "Activity",
      "source": "Receita Federal",
      "badge": "estimado",
      "unavailable": false,
      "reason": null,
      "fields": [
        {
          "id": "cnaes",
          "type": "cnae_multi",
          "label": "CNAE",
          "description": "…",
          "source": "Receita Federal",
          "badge": "estimado",
          "options": [{ "value": "69", "label": "69 — Atividades jurídicas, de contabilidade e auditoria" }],
          "optionsField": "cnaes",
          "min": 0,
          "max": 1000,
          "unavailable": false,
          "reason": null
        }
      ]
    }
  ],
  "datasets": [
    {
      "dataset": "receita-cnpj",
      "period": "2026-11",
      "rows": 28654370,
      "finishedAt": "2026-11-18T14:27:00.000Z",
      "notes": "all Brazil"
    }
  ]
}
```

`badge`, `unavailable`, `reason`, `options`, `optionsField`, `min`, `max` and `description` are omitted when they do not apply. `datasets` lists the latest import of each source (`receita-cnpj`, `cnpj-extras`, `pgfn`, `city-geo`, `cep-geo`, …). A dataset still loading has `finishedAt: null`.

### Groups and field ids

The search / map / radar `filters` object uses the field `id` as the key. Ids are stable.

| Group | Fields |
| --- | --- |
| `activity` | `cnaes` (string[], 2–7 digits or formatted CNAE; prefixes are expanded), `cnaeScope` (`primary` \| `any`, default treated as `any`) |
| `location` | `states` (UF codes, max 27), `state` (single UF, merged with `states`), `cities` / `city` (name, or `Name - UF`), `districts`, `excludeCities`, `excludeDistricts`, `postalCodes` (8-digit CEP), `radiusFromCnpj` (14 digits) + `radiusKm` |
| `cadastral` | `legalNatureKind` (`privada` \| `publica` \| `sem_fins_lucrativos`), `situations` (the base stores active `02` only), `branch` (`matriz` \| `filial`), `branchCountMin` / `branchCountMax`, `openedFrom` / `openedTo` (`yyyy-mm-dd`; the catalog shows them as the date range of `openedFrom`), `cnpjs` (8- or 14-digit, punctuation stripped), `names`, `capitalMin` / `capitalMax`, `sizes` (`mei` \| `me` \| `epp` \| `demais`), `simples`, `mei` |
| `partners` | `partnerName`, `partnerQualification` (Receita code), `partnerCountMin` / `partnerCountMax`, `foreignPartner` |
| `estimates` (badge `estimado`) | `employeesMin` / `employeesMax` (estimated band from porte + CNAE; unknown porte is kept), `simplesAnnex` (`1`–`5`, numbers, not strings) |
| `debts` | `hasDebt`, `debtKind` (`fgts` \| `previdenciaria` \| `naoPrevidenciaria`), `debtMin` |
| `trade` | `importer`, `exporter`, `tradeYear` — **unavailable**. The official MDIC list was discontinued in 2023 for tax secrecy. Sending these filters yields no rows until an official source exists. |
| `digital` | `hasWebsite`, `hasInstagram`, `hasLinkedin`, `hasFacebook` (stored enrichment), `hasPhone`, `hasEmailDomain` (Receita) |

Also accepted on `filters` but not drawn as a catalog control:

- `excludeKnown` (boolean, default `false`): when `true`, drop companies already in the workspace (candidates, accounts, exclusions).
- `query` (optional free text, currently unused by the SQL search; reserved).

Empty `filters` is valid: the newest active establishments are returned (paginated).

### Options — `descoberta/options`

Input:

```json
{ "field": "cities", "state": "SP", "query": "camp", "limit": 50 }
```

- `field`: `cities` | `cnaes` | `legalNatures` | `partnerQualifications`
- `state` is **required** for `cities`
- `query` optional, max 80 characters
- `limit` default 50, max 500

Output: `{ "field": "cities", "options": [{ "value": "Campinas - SP", "label": "Campinas - SP" }] }`

For `cnaes`, `value` is a division (2 digits) when `query` is empty, or a 7-digit subclass when the user types a code or words. The search endpoint expands prefixes to subclasses.

`cities` uses municipality coordinates once `city-geo` is imported. `legalNatures` and `partnerQualifications` fill after the Receita extras import.

## Search — `descoberta/search`

Input:

```json
{
  "filters": { "cnaes": ["6920601"], "states": ["SP"], "mei": false },
  "limit": 50,
  "cursor": null
}
```

- `limit` default 50, max 200
- `cursor` is the opaque `nextCursor` from the previous page

Output:

```json
{
  "items": [ { "cnpj": "…", "legalName": "…", "latitude": -23.55, "longitude": -46.63, "geoPrecision": "cep", "employeeBand": { "min": 1, "max": 9, "label": "1-9", "source": "estimate-porte" } } ],
  "nextCursor": "eyJvIjoiMjAyNC0wMS0wMSIsImMiOiIuLi4ifQ",
  "total": 1234,
  "totalIsExact": true
}
```

When the `COUNT(*)` does not finish in 15 seconds, `total` is omitted and `totalIsExact` is `false`. `nextCursor` is `null` on the last page. Order is `openedAt` descending, then `cnpj`.

Each item includes cadastral fields, estimated `employeeBand` / `simplesAnnex` when known, PGFN amounts when present, enrichment URLs, and a point:

- `latitude` / `longitude` may be `null`
- `geoPrecision`: `cep` (CEP centroid), `municipality` (IBGE city centroid), `address` (reserved, not written yet), or `none`

## Map aggregates — `descoberta/mapAggregates`

Input:

```json
{
  "filters": { "cnaes": ["691"] },
  "level": "uf",
  "bbox": { "south": -25, "west": -53, "north": -19, "east": -44 },
  "zoom": 8
}
```

- `level`: `uf` | `municipality` | `grid`
- `bbox` is optional for `uf` and `municipality`, **required** for `grid` (`south < north`, `west < east`, no antimeridian wrap)
- `zoom` is used only for `grid` (2–16, default 8). Cell size in degrees is `360 / 2^zoom`.

Output:

```json
{
  "level": "grid",
  "cellDegrees": 1.40625,
  "geoPrecision": "cep",
  "buckets": [
    { "count": 42, "latitude": -23.5, "longitude": -46.6, "state": "SP", "cityCode": "7107", "city": "Campinas" }
  ]
}
```

`state` / `cityCode` / `city` are set for `uf` and `municipality`. `latitude` / `longitude` are set for `municipality` (when geo is loaded) and `grid` (cell centre). At most 4000 buckets. `geoPrecision` is the best precision currently loaded in the database, not per bucket.

## Map points — `descoberta/mapPoints`

Input: `filters`, required `bbox`, `limit` (default 500, max 2000).

Output: `{ "items": [ /* same shape as search items */ ], "truncated": true, "geoPrecision": "cep" }`

Companies without a point are not returned. When `truncated` is true, zoom in or switch to `mapAggregates` with `level: "grid"`.

## Radar — `descoberta/radar`

Input:

```json
{
  "filters": { "cnaes": ["6920601"] },
  "latitude": -23.5505,
  "longitude": -46.6333,
  "radiusKm": 10,
  "limit": 20
}
```

- `radiusKm` > 0, max 1000
- `limit` default 20, max 100 (nearest N)

Output:

```json
{
  "count": 85,
  "countIsExact": true,
  "nearest": [ { "cnpj": "…", "distanceKm": 1.2, "geoPrecision": "cep" } ],
  "geoPrecision": "cep"
}
```

`count` is every matching company inside the radius, not only `nearest`. If the count times out, `count` is at least `nearest.length` and `countIsExact` is `false`. Distance uses a spherical haversine (6371 km). A company without a point is not counted.

The same radius can also be asked as a list filter: `radiusFromCnpj` + `radiusKm` on `filters` (centre = that CNPJ's point).

## Route corridor — `descoberta/corridor`

Input: `filters`, `path` (`[longitude, latitude]` pairs, 2–5000, e.g. the OSRM geometry), `corridorKm` (0.1–5, default 1.5), `limit` (1–500, default 200).

Output: `{ "items": [ /* search items + distanceToRouteKm */ ], "truncated": false, "geoPrecision": "cep" }`

Nearest to the route first. Rows are narrowed by one padded box per stretch of the route and ranked by distance to the route, so a long route is not limited to the newest companies in its bounding box. `truncated` is true when more companies lie in the corridor than `limit`, or when ranking took longer than 20 s (then `items` is empty: narrow the filters).

## List quota — `descoberta/listQuota`

Input: none. Output: `{ "monthlyQuota": 1000, "used": 12, "remaining": 988, "resetsAt": "2026-12-01T03:00:00.000Z" }`.

The quota counts companies added to the Descoberta list (discovery candidates with `source: "descoberta"`) in the current America/Sao_Paulo calendar month. It is separate from platform (AI) credits.

## Add to list — `descoberta/addToList`

Input:

```json
{ "source": { "kind": "radar", "latitude": -23.55, "longitude": -46.63, "radiusKm": 5, "filters": { "cnaes": ["6920601"] } }, "max": 100 }
```

or `{ "source": { "kind": "cnpjs", "cnpjs": ["11222333000181"] }, "max": 1 }` (14-digit CNPJs, up to 1000).

Output: `{ "requested", "added", "skipped", "overQuota", "remainingQuota", "monthlyQuota", "resetsAt" }`.

Companies come from the preloaded base (radar: the nearest `max` in the radius). Each joins the list as a discovery candidate unless it is already there, already an account, excluded, or dismissed in the last 90 days (`skipped`). The server stops at the remaining monthly quota (`overQuota`) and runs one addition at a time per workspace. No outside registry lookups and no platform credits.

## Geo coverage — `descoberta/geoCoverage`

Input: none.

Output:

```json
{
  "establishments": 28654370,
  "withCep": 28573770,
  "missingCep": 76440,
  "distinctCep": 1158188,
  "withCityGeo": 0,
  "withCepCentroid": 0,
  "placeable": 0,
  "cityGeoRows": 0,
  "cepGeoRows": 0,
  "currentPrecision": "none",
  "exact": true
}
```

A full scan of 28M establishments can take about a minute. If it times out, `exact` is `false`, `establishments` comes from the last Receita import (or a planner estimate), `withCityGeo` / `placeable` are estimated once the small geo tables are loaded, and `withCep*` may be zero. Call this after the public loaders finish rather than on every map pan.

### Measured CEP coverage (Receita base, 26 Nov 2026, America/Sao_Paulo)

Counted on the live establishments table (before city/CEP geo tables were loaded):

| | Count | Share |
| --- | ---: | ---: |
| Establishments (active) | 28,654,370 | 100% |
| With an 8-digit CEP | 28,573,770 | 99.73% |
| Missing CEP | 76,440 | 0.27% |
| Distinct CEPs | 1,158,188 | |

So a public CEP-centroid table that covers those 1.16M codes can place virtually the whole base, to neighbourhood/street-group precision rather than city centre.

There is no `postalCode` index yet (a btree on 28M rows would lock the table during migrate). After `cep_geo` is loaded, operators may add concurrently:

```sql
CREATE INDEX CONCURRENTLY cnpj_establishments_postalCode_idx
  ON cnpj_establishments ("postalCode");
```

## Geocoding plan

Companies in `cnpj_establishments` have address text and CEP, but no latitude/longitude. Live street geocoding (Nominatim at 1 req/s, BrasilAPI, ViaCEP) cannot be used for 28M rows: it would take months and, for ViaCEP/BrasilAPI, often returns a single point per city. The product already uses those APIs only when placing one candidate on the map.

Points are resolved, in order, as `COALESCE(cep_geo, cnpj_city_geo)`:

1. **Municipality centroids (v1)** — `cnpj_city_geo`, loaded by the worker from [kelvins/municipios-brasileiros](https://github.com/kelvins/municipios-brasileiros) (IBGE coordinates) mapped to Receita city codes by folded name + majority UF. Precision: `municipality`. Enough for UF choropleths, city aggregates, and a coarse radar. Coverage should be nearly every establishment with a Receita city code (~5,572 municipalities).
2. **CEP centroids (v2)** — `cep_geo`, loaded after city geo from the MIT dataset [polvoazul/CEPS-Brasil](https://github.com/polvoazul/CEPS-Brasil) (release `2026-02`, `ceps-20260227.csv.zip`, ~34 MB). The file is a redistribution of Base dos Dados [`br_bd_diretorios_brasil.cep`](https://console.cloud.google.com/bigquery?p=basedosdados&d=br_bd_diretorios_brasil&t=cep&page=table). Precision: `cep`. Expected match: the 1,158,188 distinct CEPs in the Receita base, about 99.7% of establishments. This is the default point once the table is filled.
3. **Street-level (later, not in this API version)** — reserved `geoPrecision: "address"`. Only for priority enrichment segments, via a self-hosted Nominatim or similar; never the public 1 req/s endpoint for the full base.

The Correios DNE is not used: it is not a freely redistributable dataset.

## Verification (no new UI)

With a signed-in session cookie and `x-althius-space-id`:

```bash
curl -sS -X POST "$ORIGIN/rpc/descoberta/catalog" \
  -H "content-type: application/json" \
  -H "cookie: $COOKIE" \
  -H "x-althius-space-id: $SPACE" \
  --data '{"json":{}}'

curl -sS -X POST "$ORIGIN/rpc/descoberta/search" \
  -H "content-type: application/json" \
  -H "cookie: $COOKIE" \
  -H "x-althius-space-id: $SPACE" \
  --data '{"json":{"filters":{"cnaes":["6920601"],"states":["SP"],"mei":false},"limit":5}}'

curl -sS -X POST "$ORIGIN/rpc/descoberta/mapAggregates" \
  -H "content-type: application/json" \
  -H "cookie: $COOKIE" \
  -H "x-althius-space-id: $SPACE" \
  --data '{"json":{"filters":{"cnaes":["6920601"]},"level":"uf"}}'

curl -sS -X POST "$ORIGIN/rpc/descoberta/radar" \
  -H "content-type: application/json" \
  -H "cookie: $COOKIE" \
  -H "x-althius-space-id: $SPACE" \
  --data '{"json":{"latitude":-23.5505,"longitude":-46.6333,"radiusKm":5,"limit":10,"filters":{"cnaes":["6920601"]}}}'
```

Unit tests cover the catalog shape, filter parsing, grid size, haversine, CNAE/CEP parsing, and the filter-to-query mapper. Map/radar SQL is exercised after the worker has loaded geo tables.

## Indexes and migrations

- `20270114000000_company_base_public_datasets` — natures, partners, PGFN, enrichment queue, `cnpj_city_geo`, reserved `trade_companies`
- `20270115000000_descoberta_geo` — `cep_geo`, `(lat, lng)` on `cnpj_city_geo`, `(state, cityCode)` on `cnpj_establishments`
