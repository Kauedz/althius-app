import { metaAdIndexIsFresh } from "@althius/db";
import { describe, expect, it, vi } from "vitest";
import {
  createMetaAdLibraryIndexer,
  defaultSegmentKeywords,
  pageKeyOf,
  toIndexAdvertiser,
} from "./meta-ad-library-indexer.js";
import { ACCOUNTING_SEGMENT_KEYWORDS } from "./registry-first-ads.js";

describe("meta ad library indexer helpers", () => {
  it("uses the accounting keyword set and a stable page key", () => {
    expect(defaultSegmentKeywords("contabilidade")).toEqual([...ACCOUNTING_SEGMENT_KEYWORDS]);
    expect(pageKeyOf({ name: "Valorix Contabilidade Online", pageId: "111", domains: [] })).toBe(
      "111",
    );
    expect(pageKeyOf({ name: "Valorix Contabilidade Online", domains: [] })).toBe(
      "name:valorixcontabilidadeonline",
    );
    const stored = toIndexAdvertiser({
      name: "Valorix Contabilidade Online",
      pageId: "111",
      domains: ["vallorcont.com.br"],
      adLibraryUrl: "https://www.facebook.com/ads/library/?id=1",
    });
    expect(stored).toMatchObject({
      pageKey: "111",
      pageName: "Valorix Contabilidade Online",
      domains: ["vallorcont.com.br"],
    });
  });

  it("treats an index older than 24 hours as stale", () => {
    const now = new Date("2026-11-26T17:00:00Z");
    expect(metaAdIndexIsFresh(new Date("2026-11-26T10:00:00Z"), now)).toBe(true);
    expect(metaAdIndexIsFresh(new Date("2026-11-25T16:00:00Z"), now)).toBe(false);
    expect(metaAdIndexIsFresh(null, now)).toBe(false);
  });

  it("keeps the Apify-backed Meta Ad Library indexer disabled until the official Meta token is wired", async () => {
    const token = vi.fn(async () => "apify-token-must-not-be-used");
    const fetchImpl = vi.fn();
    const prisma = {
      metaAdLibraryIndexRun: { findFirst: vi.fn(async () => null) },
      metaAdLibraryAdvertiser: { count: vi.fn(async () => 0) },
    };
    const run = createMetaAdLibraryIndexer({
      prisma: prisma as never,
      token,
      fetchImpl: fetchImpl as never,
      now: () => new Date("2026-11-27T07:30:00Z").getTime(), // 04:30 America/Sao_Paulo
    });
    await run();
    await run({ force: true });
    expect(token).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(prisma.metaAdLibraryIndexRun.findFirst).not.toHaveBeenCalled();
  });
});
