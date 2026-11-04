import { SIGNAL_NICHES, SIGNAL_TYPES } from "@althius/core/signal-catalog";
import { describe, expect, it } from "vitest";
import {
  forYourNiche,
  isoWeek,
  latestDetections,
  mostActive,
  signalOfTheWeek,
} from "./signal-shelves";

describe("isoWeek", () => {
  it("counts weeks from Monday", () => {
    expect(isoWeek(new Date("2026-11-02T12:00:00Z"))).toEqual({ year: 2026, week: 45 });
    expect(isoWeek(new Date("2026-11-01T12:00:00Z"))).toEqual({ year: 2026, week: 44 });
    expect(isoWeek(new Date("2026-11-08T12:00:00Z"))).toEqual({ year: 2026, week: 45 });
  });

  it("puts the first days of January in the last week of the year before when they belong there", () => {
    expect(isoWeek(new Date("2027-01-01T12:00:00Z"))).toEqual({ year: 2026, week: 53 });
  });
});

describe("signalOfTheWeek", () => {
  const none = new Set<string>();

  it("is the same signal all week and another one the next", () => {
    const monday = signalOfTheWeek(SIGNAL_TYPES, none, new Date("2026-11-02T08:00:00Z"));
    const sunday = signalOfTheWeek(SIGNAL_TYPES, none, new Date("2026-11-08T20:00:00Z"));
    const nextMonday = signalOfTheWeek(SIGNAL_TYPES, none, new Date("2026-11-09T08:00:00Z"));
    expect(monday).toBeDefined();
    expect(sunday).toBe(monday);
    expect(nextMonday).not.toBe(monday);
  });

  it("leaves out the signals already monitored", () => {
    const date = new Date("2026-11-02T08:00:00Z");
    const first = signalOfTheWeek(SIGNAL_TYPES, none, date);
    const other = signalOfTheWeek(SIGNAL_TYPES, new Set([first?.name ?? ""]), date);
    expect(other).toBeDefined();
    expect(other?.name).not.toBe(first?.name);
  });

  it("is undefined when there is nothing to pick", () => {
    expect(signalOfTheWeek([], none, new Date())).toBeUndefined();
    const everything = new Set(SIGNAL_TYPES.map((type) => type.name));
    expect(signalOfTheWeek(SIGNAL_TYPES, everything, new Date())).toBeUndefined();
  });
});

describe("forYourNiche", () => {
  it("offers only what fits every niche until a niche is chosen", () => {
    const shown = forYourNiche(SIGNAL_TYPES, "");
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every((type) => type.nicheIds.length === SIGNAL_NICHES.length)).toBe(true);
  });

  it("offers what lists the chosen niche, including what fits every niche", () => {
    const shown = forYourNiche(SIGNAL_TYPES, "logistica-e-transporte");
    expect(shown.every((type) => type.nicheIds.includes("logistica-e-transporte"))).toBe(true);
    expect(shown.length).toBeGreaterThanOrEqual(forYourNiche(SIGNAL_TYPES, "").length);
  });
});

describe("mostActive", () => {
  it("orders the signals by their active monitors and drops the ones with none", () => {
    const [a, b, c] = SIGNAL_TYPES;
    if (!a || !b || !c) throw new Error("catalog too small");
    const monitors = [
      { name: b.name, active: true },
      { name: a.name, active: true },
      { name: b.name, active: true },
      { name: c.name, active: false },
    ];
    expect(mostActive(SIGNAL_TYPES, monitors).map((type) => type.id)).toEqual([b.id, a.id]);
  });

  it("is empty with no monitors", () => {
    expect(mostActive(SIGNAL_TYPES, [])).toEqual([]);
  });
});

describe("latestDetections", () => {
  const account = (id: string, firedAt: string | null) => ({
    id,
    name: `Company ${id}`,
    domain: `${id}.example`,
    lastSignal: firedAt ? { phrase: `Phrase ${id}`, firedAt, source: null } : null,
  });

  it("lists the accounts by their newest signal, newest first, at most the limit", () => {
    const accounts = [
      account("a", "2026-10-01T00:00:00.000Z"),
      account("b", "2026-10-30T00:00:00.000Z"),
      account("c", null),
      account("d", "2026-10-15T00:00:00.000Z"),
    ];
    expect(latestDetections(accounts, 2)).toEqual([
      {
        accountId: "b",
        name: "Company b",
        domain: "b.example",
        phrase: "Phrase b",
        firedAt: "2026-10-30T00:00:00.000Z",
      },
      {
        accountId: "d",
        name: "Company d",
        domain: "d.example",
        phrase: "Phrase d",
        firedAt: "2026-10-15T00:00:00.000Z",
      },
    ]);
  });

  it("is empty when no account has a signal", () => {
    expect(latestDetections([account("a", null)], 4)).toEqual([]);
  });
});
