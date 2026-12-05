import { describe, expect, it } from "vitest";
import {
  caveatsForCompany,
  failedReceitaBulkCuts,
  instinctStageOrder,
  mergeCaveats,
  needsMapsRating,
  needsPerLeadCheck,
  sortSignalsByRarity,
} from "./discovery-pipeline.js";
import type { RequirementResult } from "./discovery-qualification.js";

describe("instinct pipeline", () => {
  it("orders stages rarest-signal first, cheap Receita cuts next, per-lead last", () => {
    expect(instinctStageOrder()).toEqual(["signal", "receita_bulk", "per_lead"]);
  });

  it("sorts mixed signals so the rarest is searched first", () => {
    expect(
      sortSignalsByRarity([
        "abertura-de-vagas",
        "anuncios-meta",
        "licitacoes",
        "abertura-de-vagas",
      ]),
    ).toEqual(["anuncios-meta", "licitacoes", "abertura-de-vagas", "abertura-de-vagas"]);
  });

  it("does not fetch Maps rating until cadastral cuts have passed and a rating filter is on", () => {
    const reprovado: RequirementResult[] = [{ id: "mei", group: "cadastrais", state: "reprovado" }];
    expect(failedReceitaBulkCuts(reprovado)).toBe(true);
    expect(failedReceitaBulkCuts([{ id: "cnpj", group: "cadastrais", state: "confirmado" }])).toBe(
      false,
    );
    expect(needsPerLeadCheck({ minRating: 4.5 })).toBe(true);
    expect(needsMapsRating({ minRating: 4.5 }, {})).toBe(true);
    expect(needsMapsRating({ minRating: 4.5 }, { rating: 4.8, reviews: 40 })).toBe(false);
    expect(needsPerLeadCheck({})).toBe(false);
  });

  it("flags revenue as a porte estimate, few reviews, and a possible successor CNPJ", () => {
    const rows = caveatsForCompany({
      estimatedAnnualRevenue: { label: "De R$ 81 mil a R$ 360 mil/ano (ME)" },
      reviews: 8,
      openedAt: "2025-06-01",
      now: new Date("2026-11-26T12:00:00Z"),
    });
    expect(rows.map((row) => row.code)).toEqual(["revenue_porte_estimado", "few_reviews"]);
    expect(rows[0]?.message).toMatch(/estimado/i);

    const successor = caveatsForCompany({
      reviews: 80,
      openedAt: "2025-08-01",
      now: new Date("2026-11-26T12:00:00Z"),
    });
    expect(successor.map((row) => row.code)).toContain("possible_successor_cnpj");
  });

  it("merges caveats by code without duplicates", () => {
    const merged = mergeCaveats(
      [{ code: "few_reviews", message: "a", source: "google_maps" }],
      [
        { code: "few_reviews", message: "b" },
        { code: "revenue_porte_estimado", message: "c", source: "receita_porte" },
      ],
    );
    expect(merged).toEqual([
      { code: "few_reviews", message: "a", source: "google_maps" },
      { code: "revenue_porte_estimado", message: "c", source: "receita_porte" },
    ]);
  });
});
