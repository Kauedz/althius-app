import { describe, expect, it } from "vitest";
import { truncateCnpjPartners, truncatePgfnDebts } from "./company-base.js";

function recorder() {
  const statements: string[] = [];
  const db = {
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      statements.push(strings.reduce((sql, part, index) => sql + part + (index < values.length ? String(values[index]) : ""), ""));
      return 0;
    },
    $queryRaw: async () => [],
  };
  return { db, statements };
}

describe("public dataset clears", () => {
  it("deletes partners in batches instead of TRUNCATE so althius_app can run it", async () => {
    const { db, statements } = recorder();
    await truncateCnpjPartners(db);
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/DELETE FROM "cnpj_partners"/);
    expect(statements[0]).not.toMatch(/TRUNCATE/i);
  });

  it("deletes PGFN debts in batches instead of TRUNCATE so althius_app can run it", async () => {
    const { db, statements } = recorder();
    await truncatePgfnDebts(db);
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/DELETE FROM "pgfn_debts"/);
    expect(statements[0]).not.toMatch(/TRUNCATE/i);
  });
});
