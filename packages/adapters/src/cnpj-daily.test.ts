import { describe, expect, it, vi } from "vitest";
import {
  fetchDailyCnpjRows,
  listingLastModified,
  monthNeedsRefresh,
  parseDailyCnpjRows,
} from "./cnpj-daily.js";

describe("receita daily refresh helpers", () => {
  it("reads the latest getlastmodified from a WebDAV listing", () => {
    const xml = `
      <d:response><d:getlastmodified>Sat, 15 Nov 2026 08:00:00 GMT</d:getlastmodified></d:response>
      <d:response><d:getlastmodified>Wed, 18 Nov 2026 12:30:00 GMT</d:getlastmodified></d:response>
    `;
    expect(listingLastModified(xml)?.toISOString()).toBe("2026-11-18T12:30:00.000Z");
  });

  it("refreshes when a newer month is published or the current month was republished", () => {
    const importedAt = new Date("2026-11-18T15:00:00Z");
    expect(
      monthNeedsRefresh({ latestMonth: "2026-12", importedMonth: "2026-11", importedAt }),
    ).toBe(true);
    expect(
      monthNeedsRefresh({
        latestMonth: "2026-11",
        importedMonth: "2026-11",
        listingModified: new Date("2026-11-18T15:00:00Z"),
        importedAt,
      }),
    ).toBe(false);
    expect(
      monthNeedsRefresh({
        latestMonth: "2026-11",
        importedMonth: "2026-11",
        listingModified: new Date("2026-11-25T09:00:00Z"),
        importedAt,
      }),
    ).toBe(true);
  });

  it("parses a daily JSON list of new CNPJs", () => {
    const rows = parseDailyCnpjRows({
      companies: [
        { cnpj: "12.345.678/0001-90", legalName: "Nova ME", openedAt: "2026-11-25", state: "SP" },
        { cnpj: "123", legalName: "ignored" },
      ],
    });
    expect(rows).toEqual([
      { cnpj: "12345678000190", legalName: "Nova ME", openedAt: "2026-11-25", state: "SP" },
    ]);
  });

  it("returns an empty list when no daily URL is configured", async () => {
    expect(await fetchDailyCnpjRows({ env: {} })).toEqual([]);
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => [{ cnpj: "12345678000190", name: "X" }],
    })) as unknown as typeof fetch;
    const rows = await fetchDailyCnpjRows({
      url: "https://example.invalid/daily.json",
      fetchImpl,
    });
    expect(rows[0]?.cnpj).toBe("12345678000190");
    expect(rows[0]?.legalName).toBe("X");
  });
});
