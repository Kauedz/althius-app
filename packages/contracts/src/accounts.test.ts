import { describe, expect, it } from "vitest";
import {
  ACCOUNT_STAGES,
  ASSIGNABLE_ACCOUNT_STAGES,
  type CompanyRegistry,
  CreateAccountInput,
  CreateContactInput,
  ImportAccountsInput,
  isSignalValid,
  MoveAccountInput,
  mergeRegistryContacts,
  normalizeAccountLink,
  normalizeCnpj,
  normalizeDomain,
  withRegistryContact,
} from "./accounts.js";

const DAY = 24 * 60 * 60 * 1000;

describe("normalizeCnpj", () => {
  it("validates the CNPJ check digits", () => {
    expect(normalizeCnpj("11.222.333/0001-81")).toBe("11222333000181");
    expect(normalizeCnpj(" 11222333000181 ")).toBe("11222333000181");
    expect(normalizeCnpj("11.222.333/0001-82")).toBeNull();
    expect(normalizeCnpj("00000000000000")).toBeNull();
    expect(normalizeCnpj("1122233300018")).toBeNull();
    expect(normalizeCnpj("")).toBeNull();
  });
});

describe("normalizeDomain", () => {
  it.each([
    ["https://www.Acme.com/pt", "acme.com"],
    ["acme.com:8080", "acme.com"],
    ["  ACME.com  ", "acme.com"],
    ["http://sub.acme.com.br/a?b=1#c", "sub.acme.com.br"],
    ["www.acme.com", "acme.com"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(normalizeDomain(input)).toBe(expected);
  });

  it.each(["acme", "", "   ", "https://"])("rejects %j", (input) => {
    expect(normalizeDomain(input)).toBeNull();
  });
});

describe("isSignalValid", () => {
  const now = new Date("2026-10-31T12:00:00.000Z");

  it("counts a signal as valid until its 30th day", () => {
    const at = (offset: number) => new Date(now.getTime() - offset).toISOString();
    expect(isSignalValid(at(30 * DAY - 60 * 60 * 1000), now)).toBe(true);
    expect(isSignalValid(at(30 * DAY), now)).toBe(false);
    expect(isSignalValid(at(0), now)).toBe(true);
  });

  it("does not count a signal fired in the future", () => {
    expect(isSignalValid(new Date(now.getTime() + DAY).toISOString(), now)).toBe(false);
  });
});

describe("stages", () => {
  it("refuses In CRM as an assignable stage", () => {
    expect(ACCOUNT_STAGES).toContain("in_crm");
    expect(ASSIGNABLE_ACCOUNT_STAGES).not.toContain("in_crm");
    expect(MoveAccountInput.safeParse({ id: "a", stage: "in_crm" }).success).toBe(false);
    expect(MoveAccountInput.safeParse({ id: "a", stage: "meeting" }).success).toBe(true);
    expect(CreateAccountInput.safeParse({ name: "Acme", stage: "in_crm" }).success).toBe(false);
  });
});

describe("inputs", () => {
  it("keeps the optional fields optional and defaults the stage", () => {
    const parsed = CreateAccountInput.parse({ name: "Acme" });
    expect(parsed.stage).toBe("discovery");
    expect(parsed.domain).toBeUndefined();
    expect(CreateContactInput.safeParse({ accountId: "a", name: "Maria" }).success).toBe(true);
  });

  it("trims and bounds the name", () => {
    expect(CreateAccountInput.parse({ name: "  Acme  " }).name).toBe("Acme");
    expect(CreateAccountInput.safeParse({ name: "   " }).success).toBe(false);
    expect(CreateAccountInput.safeParse({ name: "x".repeat(201) }).success).toBe(false);
  });
});

describe("ImportAccountsInput", () => {
  const row = { name: "Acme" };

  it("takes between one and a thousand rows", () => {
    expect(ImportAccountsInput.safeParse({ rows: [] }).success).toBe(false);
    expect(ImportAccountsInput.safeParse({ rows: [row] }).success).toBe(true);
    expect(ImportAccountsInput.safeParse({ rows: Array(1000).fill(row) }).success).toBe(true);
    expect(ImportAccountsInput.safeParse({ rows: Array(1001).fill(row) }).success).toBe(false);
  });

  it("lets a bad line through so it can be refused with a reason", () => {
    expect(ImportAccountsInput.safeParse({ rows: [{ name: "" }] }).success).toBe(true);
    expect(ImportAccountsInput.safeParse({ rows: [{ name: "A", fit: "maybe" }] }).success).toBe(
      false,
    );
  });
});

describe("registry contacts", () => {
  const emptyRegistry: Partial<CompanyRegistry> = {};
  it("adds the Receita phone as primary only when empty and appends later sources", () => {
    const receita = withRegistryContact(emptyRegistry, "phone", "(11) 3456-7890", "receita");
    expect(receita).toEqual({
      phone: "1134567890",
      contacts: [{ kind: "phone", value: "1134567890", source: "receita" }],
    });
    expect(withRegistryContact(receita, "phone", "1134567890", "receita")).toBe(receita);
    const enriched = withRegistryContact(receita, "phone", "11999990000", "provider");
    expect(enriched.phone).toBe("1134567890");
    expect(enriched.contacts).toHaveLength(2);
    const replaced = mergeRegistryContacts(
      receita,
      { ...emptyRegistry, phone: "1122223333", email: "x@acme.com" },
      "registry",
    );
    expect(replaced.phone).toBe("1134567890");
    expect(replaced.email).toBe("x@acme.com");
    expect(replaced.contacts?.map((entry) => entry.source)).toEqual([
      "receita",
      "registry",
      "registry",
    ]);
  });
});

describe("normalizeAccountLink", () => {
  it.each([
    ["instagram", "@acme", "https://www.instagram.com/acme"],
    ["instagram", "acme.oficial", "https://www.instagram.com/acme.oficial"],
    ["instagram", "http://instagram.com/acme/?hl=pt", "https://instagram.com/acme"],
    ["x", "@acme", "https://x.com/acme"],
    ["x", "twitter.com/acme", "https://twitter.com/acme"],
    ["linkedin", "acme-ltda", "https://www.linkedin.com/company/acme-ltda"],
    ["linkedin", "https://br.linkedin.com/company/acme/", "https://br.linkedin.com/company/acme"],
    ["facebook", "www.facebook.com/acme", "https://www.facebook.com/acme"],
    ["facebook", "https://fb.com/acme", "https://fb.com/acme"],
  ] as const)("reads %s %s as %s", (network, input, expected) => {
    expect(normalizeAccountLink(network, input)).toBe(expected);
  });

  it.each([
    ["instagram", "https://facebook.com/acme"],
    ["x", "https://evil.example/x.com/acme"],
    ["linkedin", "javascript:alert(1)"],
    ["facebook", "https://facebook.com.evil.example/acme"],
    ["instagram", "https://instagram.com/"],
    ["instagram", ""],
    ["linkedin", "two words"],
  ] as const)("refuses %s %s", (network, input) => {
    expect(normalizeAccountLink(network, input)).toBeNull();
  });
});
