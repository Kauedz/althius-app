import { formatCnpj } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import {
  parseAccountsCsv,
  parseAccountsJson,
  parseAccountsJsonBatch,
  parseAccountTableRows,
} from "./accounts-csv.js";

function syntheticCnpj(seed: number): string {
  const root = String(10_000_000 + seed).padStart(8, "0");
  const base12 = `${root}0001`;
  const digits = base12.split("").map(Number);
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const r1 = digits.reduce((sum, digit, idx) => sum + digit * w1[idx]!, 0) % 11;
  const dv1 = r1 < 2 ? 0 : 11 - r1;
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const r2 = [...digits, dv1].reduce((sum, digit, idx) => sum + digit * w2[idx]!, 0) % 11;
  const dv2 = r2 < 2 ? 0 : 11 - r2;
  return `${base12}${dv1}${dv2}`;
}

function formattedCnpj(cnpj14: string): string {
  return formatCnpj(cnpj14) ?? cnpj14;
}

describe("parseAccountsJsonBatch", () => {
  it("consolidates 4 JSON attachments with 32 unique companies, normalizing, validating, and deduplicating CNPJs", () => {
    const cnpjs = Array.from({ length: 32 }, (_, index) => syntheticCnpj(index + 1));

    // File 1: plain array of 10 companies with formatted CNPJs
    const file1 = JSON.stringify(
      cnpjs.slice(0, 10).map((cnpj, idx) => ({
        razao_social: `Empresa Sintetica ${idx + 1} Ltda`,
        cnpj: formattedCnpj(cnpj),
        site: `empresa${idx + 1}.example.test`,
        segmento: "Tecnologia",
      })),
    );

    // File 2: wrapped under `empresas`, includes 3 duplicates from file 1 (enriching missing fields)
    // + 10 new companies + 2 invalid/missing CNPJs
    const file2 = JSON.stringify({
      empresas: [
        {
          razao_social: "Empresa Sintetica 1 Ltda",
          cnpj: cnpjs[0],
          cidade: "Curitiba",
          uf: "PR",
          email: "contato1@empresa1.example.test",
          contato: "Ana Teste",
        },
        {
          nome_fantasia: "Empresa Sintetica 2",
          cnpj: `  ${formattedCnpj(cnpjs[1]!)}  `,
          porte: "MEDIO",
        },
        {
          name: "Empresa Sintetica 3 Ltda",
          cnpj: cnpjs[2],
        },
        ...cnpjs.slice(10, 20).map((cnpj, idx) => ({
          company_name: `Empresa Sintetica ${idx + 11} S.A.`,
          cnpj,
          municipio: "Campinas",
          estado: "SP",
        })),
        { razao_social: "Invalida Checksum", cnpj: "11.222.333/0001-99" },
        { razao_social: "Sem CNPJ Ltda" },
      ],
    });

    // File 3: nested Receita format (split cnpj_basico/ordem/dv under estabelecimento) + 7 new + 1 duplicate
    const file3 = JSON.stringify({
      data: {
        results: [
          ...cnpjs.slice(20, 27).map((cnpj, idx) => ({
            estabelecimento: {
              cnpj_basico: cnpj.slice(0, 8),
              cnpj_ordem: cnpj.slice(8, 12),
              cnpj_dv: cnpj.slice(12, 14),
            },
            empresa: {
              razao_social: `Empresa Sintetica ${idx + 21} Ltda`,
              porte: "EPP",
            },
          })),
          {
            cnpj: formattedCnpj(cnpjs[10]!),
            razao_social: "Empresa Sintetica 11 S.A.",
          },
        ],
      },
    });

    // File 4: CNPJ-keyed map with final 5 companies + 1 duplicate + 1 invalid short CNPJ
    const file4Map: Record<string, unknown> = {};
    cnpjs.slice(27, 32).forEach((cnpj, idx) => {
      file4Map[formattedCnpj(cnpj)] = {
        razao_social: `Empresa Sintetica ${idx + 28} Ltda`,
        domain: `empresa${idx + 28}.example.test`,
      };
    });
    file4Map[cnpjs[27]!] = { razao_social: "Empresa Sintetica 28 Duplicada" };
    file4Map["12345"] = { razao_social: "CNPJ Curto" };
    const file4 = JSON.stringify(file4Map);

    const parsed = parseAccountsJsonBatch([
      { name: "lote-1.json", text: file1 },
      { name: "lote-2.json", text: file2 },
      { name: "lote-3.json", text: file3 },
      { name: "lote-4.json", text: file4 },
    ]);

    expect(parsed.problems).toEqual([]);
    expect(parsed.sourcesProcessed).toBe(4);
    expect(parsed.rows).toHaveLength(32);
    expect(parsed.cnpjs).toHaveLength(32);
    expect(parsed.counts).toEqual({
      total: 40,
      valid: 32,
      invalid: 3,
      duplicates: 5,
    });
    expect(parsed.rejected).toHaveLength(3);

    for (const row of parsed.rows) {
      expect(row.cnpj).toMatch(/^\d{14}$/);
    }

    const first = parsed.rows.find((row) => row.cnpj === cnpjs[0]);
    expect(first).toMatchObject({
      name: "Empresa Sintetica 1 Ltda",
      domain: "empresa1.example.test",
      city: "Curitiba",
      state: "PR",
      contactName: "Ana Teste",
      contactEmail: "contato1@empresa1.example.test",
    });

    const second = parsed.rows.find((row) => row.cnpj === cnpjs[1]);
    expect(second?.size).toBe("MEDIO");
  });

  it("supports NDJSON input and flags malformed JSON files in problems", () => {
    const c1 = syntheticCnpj(101);
    const c2 = syntheticCnpj(102);
    const ndjson = `${JSON.stringify({ name: "ND A", cnpj: c1 })}\n${JSON.stringify({ name: "ND B", cnpj: formattedCnpj(c2) })}`;

    const parsed = parseAccountsJsonBatch([
      { name: "stream.ndjson", text: ndjson },
      { name: "broken.json", text: "{ not valid json" },
    ]);

    expect(parsed.problems).toContain("invalid-json");
    expect(parsed.sourcesProcessed).toBe(1);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.counts).toEqual({ total: 2, valid: 2, invalid: 0, duplicates: 0 });
  });

  it("returns invalid-json problem when all inputs fail to parse", () => {
    const parsed = parseAccountsJson("{bad", "bad.json");
    expect(parsed.problems).toEqual(["invalid-json"]);
    expect(parsed.counts).toEqual({ total: 0, valid: 0, invalid: 0, duplicates: 0 });
  });

  it("keeps CSV and tabular (XLSX) parsing working including optional CNPJ column", () => {
    const c1 = syntheticCnpj(201);
    const csv = [
      "Empresa,CNPJ,Site,Contato,Email",
      `Alpha Ltda,${formattedCnpj(c1)},alpha.example.test,Joao,joao@alpha.example.test`,
      "Beta Ltda,,beta.example.test,,",
    ].join("\n");

    const fromCsv = parseAccountsCsv(csv);
    expect(fromCsv.problems).toEqual([]);
    expect(fromCsv.rows).toHaveLength(2);
    expect(fromCsv.rows[0]).toMatchObject({
      name: "Alpha Ltda",
      cnpj: c1,
      domain: "alpha.example.test",
      contactName: "Joao",
      contactEmail: "joao@alpha.example.test",
    });
    expect(fromCsv.rows[1]).toMatchObject({
      name: "Beta Ltda",
      domain: "beta.example.test",
    });

    const fromTable = parseAccountTableRows([
      ["Company", "Documento", "Website"],
      ["Gamma S.A.", c1, "gamma.example.test"],
    ]);
    expect(fromTable.problems).toEqual([]);
    expect(fromTable.rows[0]).toMatchObject({
      name: "Gamma S.A.",
      cnpj: c1,
      domain: "gamma.example.test",
    });
  });
});
