import { describe, expect, it, vi } from "vitest";
import {
  confirmedSearchStillOpen,
  registrySizesOf,
  shapeDiscoverySearchArgs,
} from "./discovery-search-approval.js";

describe("a size the registry knows", () => {
  it("keeps the registry's codes and turns a head count into the sizes that fit it", () => {
    expect(registrySizesOf("ME")).toEqual(["me"]);
    expect(registrySizesOf("2-20")).toEqual(["me", "epp"]);
    expect(registrySizesOf("2 a 20 funcionários")).toEqual(["me", "epp"]);
    expect(registrySizesOf("200 a 500")).toEqual(["demais"]);
    expect(registrySizesOf("qualquer")).toEqual([]);
  });
});

describe("a search before its card", () => {
  it("is shaped to the sizes the registry keeps", () => {
    expect(shapeDiscoverySearchArgs({ exactCount: 10, sizes: ["2-20"] })).toEqual({
      args: { exactCount: 10, sizes: ["me", "epp"] },
    });
  });

  it("keeps posting recency with the other search filters", () => {
    expect(
      shapeDiscoverySearchArgs({
        exactCount: 10,
        signal: "abertura-de-vagas",
        sizes: ["2-20"],
        postedWithin: "24h",
      }),
    ).toEqual({
      args: {
        exactCount: 10,
        signal: "abertura-de-vagas",
        sizes: ["me", "epp"],
        postedWithin: "24h",
      },
    });
  });

  it("refuses a signal no source can look for, while allowing Meta ads discovery", () => {
    const ads = shapeDiscoverySearchArgs({ exactCount: 10, signal: "anuncios" });
    expect(ads).toMatchObject({ error: expect.stringContaining("not a filter") });
    expect(shapeDiscoverySearchArgs({ exactCount: 10, signal: "anuncios-meta" })).toEqual({
      args: { exactCount: 10, signal: "anuncios-meta" },
    });
    expect(shapeDiscoverySearchArgs({ exactCount: 10, signal: "abertura-de-vagas" })).toEqual({
      args: { exactCount: 10, signal: "abertura-de-vagas" },
    });
  });

  it("stops an implausible role and CNAE before the person confirms a search", () => {
    expect(
      shapeDiscoverySearchArgs({
        exactCount: 10,
        signal: "abertura-de-vagas",
        jobRoles: ["Tech Lead"],
        cnaes: ["56.10-1"],
      }),
    ).toMatchObject({
      stop: true,
      reason: "implausible_sector",
      guidance: expect.stringContaining("Do not spend credits"),
      suggestions: expect.arrayContaining(["Gerente de restaurante"]),
    });
  });

  it("lets an implausible role and CNAE through only after the person chose to proceed", () => {
    const args = {
      exactCount: 10,
      signal: "abertura-de-vagas",
      jobRoles: ["Tech Lead"],
      cnaes: ["56.10-1"],
    };
    expect(shapeDiscoverySearchArgs({ ...args, proceedDespiteImplausible: true })).toEqual({
      args: { ...args, proceedDespiteImplausible: true },
    });
    expect(shapeDiscoverySearchArgs({ ...args, proceedDespiteImplausible: "true" })).toMatchObject({
      stop: true,
      reason: "implausible_sector",
    });
  });
});

describe("one card per request", () => {
  const scope = { spaceId: "ws", threadId: "t", userId: "u" };
  const db = (effects: Array<{ request: unknown; result: unknown }>) => ({
    run: { findMany: vi.fn(async () => [{ id: "r1" }]) },
    externalEffect: { findMany: vi.fn(async () => effects) },
  });

  it("covers a retry of a confirmed search that delivered nothing", async () => {
    const prisma = db([{ request: { exactCount: 10 }, result: null }]);
    expect(await confirmedSearchStillOpen(prisma as never, scope, { exactCount: 10 })).toBe(true);
  });

  it("never covers more companies than were confirmed", async () => {
    const prisma = db([{ request: { exactCount: 5 }, result: null }]);
    expect(await confirmedSearchStillOpen(prisma as never, scope, { exactCount: 10 })).toBe(false);
  });

  it("asks again once the last search delivered companies", async () => {
    const prisma = db([{ request: { exactCount: 10 }, result: { found: 4 } }]);
    expect(await confirmedSearchStillOpen(prisma as never, scope, { exactCount: 10 })).toBe(false);
  });

  it("asks when nothing was confirmed in this chat", async () => {
    expect(await confirmedSearchStillOpen(db([]) as never, scope, { exactCount: 10 })).toBe(false);
  });
});
