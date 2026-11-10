import type { Account, Contact } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { accountsToCsv, contactsToCsv } from "./csv";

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

function contact(accountId: string, name: string, overrides: Partial<Contact> = {}): Contact {
  return {
    id: `${accountId}-${name}`,
    accountId,
    accountName: accountId,
    name,
    role: null,
    email: null,
    phone: null,
    linkedinUrl: null,
    photo: null,
    committeeRole: null,
    committeeStatus: null,
    ...overrides,
  } as Contact;
}

const HEADER =
  "Company,Website,Segment,Fit,Hot signals,Last signal,Contact,Role,Email,Phone,LinkedIn";

describe("accountsToCsv", () => {
  it("writes the header and one line per account", () => {
    const csv = accountsToCsv([
      account("Acme", {
        domain: "acme.example",
        segment: "Logistics",
        fit: "fit",
        hotSignals: 2,
        lastSignal: { phrase: "Opened jobs", firedAt: "2026-10-30T00:00:00.000Z", source: null },
        lastContactAt: null,
      }),
      account("Beta"),
    ]);
    expect(csv.split("\r\n")).toEqual([
      HEADER,
      "Acme,acme.example,Logistics,fit,2,Opened jobs,,,,,",
      "Beta,,,,0,,,,,,",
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
    expect(accountsToCsv([])).toBe(HEADER);
  });

  it("takes one line for each person of a company, so the file imports back under it", () => {
    const csv = accountsToCsv(
      [
        account("acme", { name: "Acme", domain: "acme.example" }),
        account("beta", { name: "Beta" }),
      ],
      [
        contact("acme", "Maria", {
          role: "Compras",
          email: "maria@acme.example",
          phone: "+55 11 9",
        }),
        contact("acme", "João", { linkedinUrl: "linkedin.com/in/joao" }),
      ],
    );
    expect(csv.split("\r\n")).toEqual([
      HEADER,
      "Acme,acme.example,,,0,,Maria,Compras,maria@acme.example,'+55 11 9,",
      "Acme,acme.example,,,0,,João,,,,linkedin.com/in/joao",
      "Beta,,,,0,,,,,,",
    ]);
  });
});

describe("contactsToCsv", () => {
  it("writes each person with the data of their company, in the same columns", () => {
    const csv = contactsToCsv(
      [contact("acme", "Maria", { email: "maria@acme.example" })],
      [account("acme", { name: "Acme", domain: "acme.example", fit: "fit" })],
    );
    expect(csv.split("\r\n")).toEqual([
      HEADER,
      "Acme,acme.example,,fit,0,,Maria,,maria@acme.example,,",
    ]);
  });
});
