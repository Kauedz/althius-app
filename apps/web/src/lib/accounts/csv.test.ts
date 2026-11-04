import type { Account } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { accountsToCsv } from "./csv";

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

describe("accountsToCsv", () => {
  it("writes the header and one line per account", () => {
    const csv = accountsToCsv([
      account("Acme", {
        domain: "acme.example",
        segment: "Logistics",
        fit: "fit",
        contactCount: 3,
        hotSignals: 2,
        lastSignal: { phrase: "Opened jobs", firedAt: "2026-10-30T00:00:00.000Z", source: null },
        lastContactAt: null,
      }),
      account("Beta"),
    ]);
    expect(csv.split("\r\n")).toEqual([
      "Company,Website,Segment,Fit,Contacts,Hot signals,Last signal",
      "Acme,acme.example,Logistics,fit,3,2,Opened jobs",
      "Beta,,,,0,0,",
    ]);
  });

  it("quotes commas, quotes and line breaks", () => {
    const csv = accountsToCsv([account('Acme, "The" Co', { segment: "Line\nbreak" })]);
    expect(csv).toContain('"Acme, ""The"" Co"');
    expect(csv).toContain('"Line\nbreak"');
  });

  it("neutralizes cells that start like a formula", () => {
    const csv = accountsToCsv([
      account('=HYPERLINK("http://evil.example")', { segment: "+1+1", domain: "@sum" }),
      account("-2+3"),
    ]);
    const lines = csv.split("\r\n");
    expect(lines[1]?.startsWith("'=HYPERLINK") || lines[1]?.startsWith("\"'=HYPERLINK")).toBe(true);
    expect(lines[1]).toContain("'+1+1");
    expect(lines[1]).toContain("'@sum");
    expect(lines[2]?.startsWith("'-2+3")).toBe(true);
  });

  it("exports nothing but the header for an empty list", () => {
    expect(accountsToCsv([])).toBe("Company,Website,Segment,Fit,Contacts,Hot signals,Last signal");
  });
});
