import type { Account } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import {
  filterAccounts,
  NO_FILTERS,
  readFilters,
  segmentsOf,
  sortAccounts,
  writeFilters,
} from "./filters";

function account(name: string, overrides: Partial<Account> = {}): Account {
  return {
    id: name,
    spaceId: "s",
    name,
    domain: null,
    segment: null,
    fit: null,
    stage: "discovery",
    hotSignals: 0,
    lastSignal: null,
    lastContactAt: null,
    contactCount: 0,
    committee: [],
    createdByBotId: null,
    createdByUserId: null,
    archivedAt: null,
    createdAt: "",
    updatedAt: "",
    ...overrides,
  };
}

const signal = (firedAt: string) => ({ phrase: "x", firedAt, source: null });

describe("filterAccounts", () => {
  const accounts = [
    account("A", { fit: "fit", segment: "Logística", hotSignals: 1, contactCount: 2 }),
    account("B", { fit: "not_fit", segment: "Varejo" }),
    account("C", { segment: "Logística", contactCount: 1 }),
    account("D", { fit: "fit", segment: "Varejo", hotSignals: 2 }),
  ];
  const names = (list: Account[]) => list.map((item) => item.name);

  it("shows everything without filters", () => {
    expect(filterAccounts(accounts, NO_FILTERS)).toHaveLength(4);
  });

  it("filters by fit with OR inside the group", () => {
    expect(names(filterAccounts(accounts, { ...NO_FILTERS, fit: ["fit"] }))).toEqual(["A", "D"]);
    expect(names(filterAccounts(accounts, { ...NO_FILTERS, fit: ["fit", "not_fit"] }))).toEqual([
      "A",
      "B",
      "D",
    ]);
  });

  it("treats an account with no fit evaluation as its own case", () => {
    expect(
      names(filterAccounts(accounts, { ...NO_FILTERS, fit: ["fit", "not_fit"] })),
    ).not.toContain("C");
    expect(names(filterAccounts(accounts, NO_FILTERS))).toContain("C");
  });

  it("combines groups with AND", () => {
    const result = filterAccounts(accounts, {
      ...NO_FILTERS,
      fit: ["fit"],
      segments: ["Varejo"],
    });
    expect(names(result)).toEqual(["D"]);
  });

  it("filters by with or without signals and contacts", () => {
    expect(names(filterAccounts(accounts, { ...NO_FILTERS, signal: "with" }))).toEqual(["A", "D"]);
    expect(names(filterAccounts(accounts, { ...NO_FILTERS, signal: "without" }))).toEqual([
      "B",
      "C",
    ]);
    expect(names(filterAccounts(accounts, { ...NO_FILTERS, contacts: "with" }))).toEqual([
      "A",
      "C",
    ]);
    expect(names(filterAccounts(accounts, { ...NO_FILTERS, contacts: "without" }))).toEqual([
      "B",
      "D",
    ]);
  });
});

describe("sortAccounts", () => {
  const names = (list: Account[]) => list.map((item) => item.name);

  it("sorts by priority: hot first, then fit, not fit, not evaluated", () => {
    const list = [
      account("cold fit", { fit: "fit" }),
      account("hot unevaluated", { hotSignals: 1 }),
      account("cold not fit", { fit: "not_fit" }),
      account("cold unevaluated"),
      account("hot fit", { hotSignals: 1, fit: "fit" }),
    ];
    expect(names(sortAccounts(list, "priority"))).toEqual([
      "hot fit",
      "hot unevaluated",
      "cold fit",
      "cold not fit",
      "cold unevaluated",
    ]);
  });

  it("puts a hot unevaluated account before a cold one with fit", () => {
    const list = [account("cold fit", { fit: "fit" }), account("hot", { hotSignals: 1 })];
    expect(names(sortAccounts(list, "priority"))[0]).toBe("hot");
  });

  it("breaks ties by name, ignoring accents", () => {
    const list = [account("Zeta"), account("Álamo"), account("Beta")];
    expect(names(sortAccounts(list, "priority"))).toEqual(["Álamo", "Beta", "Zeta"]);
  });

  it("sorts by last signal, newest first, accounts without signal last", () => {
    const list = [
      account("none"),
      account("old", { lastSignal: signal("2026-01-01T00:00:00.000Z") }),
      account("new", { lastSignal: signal("2026-10-01T00:00:00.000Z") }),
    ];
    expect(names(sortAccounts(list, "last-signal"))).toEqual(["new", "old", "none"]);
  });

  it("sorts by contacts, most first", () => {
    const list = [account("a", { contactCount: 1 }), account("b", { contactCount: 5 })];
    expect(names(sortAccounts(list, "contacts"))).toEqual(["b", "a"]);
  });

  it("does not change the list it receives", () => {
    const list = [account("b"), account("a")];
    sortAccounts(list, "priority");
    expect(names(list)).toEqual(["b", "a"]);
  });
});

describe("address", () => {
  it("falls back to the defaults for unknown values", () => {
    const params = new URLSearchParams("fit=maybe&signal=perhaps&contacts=lots&order=random");
    expect(readFilters(params)).toEqual({ filters: NO_FILTERS, order: "priority" });
  });

  it("round-trips the filters through the address", () => {
    const filters = {
      fit: ["fit" as const],
      segments: ["Logística", "A, B"],
      signal: "with" as const,
      contacts: "without" as const,
    };
    const written = writeFilters(new URLSearchParams("tab=contacts"), filters, "contacts");
    expect(written.get("tab")).toBe("contacts");
    expect(readFilters(written)).toEqual({ filters, order: "contacts" });
  });

  it("leaves the address clean when nothing is set", () => {
    const written = writeFilters(new URLSearchParams("view=kanban"), NO_FILTERS, "priority");
    expect(written.toString()).toBe("view=kanban");
  });
});

describe("segmentsOf", () => {
  it("lists distinct segments alphabetically, ignoring accents and empty ones", () => {
    const list = [
      account("a", { segment: "Varejo" }),
      account("b", { segment: "Álcool" }),
      account("c", { segment: "Varejo" }),
      account("d"),
    ];
    expect(segmentsOf(list)).toEqual(["Álcool", "Varejo"]);
  });
});
