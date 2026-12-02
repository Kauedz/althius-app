import { describe, expect, it, vi } from "vitest";
import { previewImportAccounts } from "./accounts-import-preview.js";

describe("previewImportAccounts", () => {
  it("correlates active/inactive Receita companies, existing accounts, B2C unmatched, and invalid rows", async () => {
    let queryCall = 0;
    const prisma = {
      targetAccount: {
        findMany: vi.fn(async () => [
          {
            id: "acc-existing",
            name: "Existing Corp",
            domain: "existing.com.br",
            legalIdentifier: null,
          },
        ]),
      },
      $queryRaw: vi.fn(async () => {
        queryCall += 1;
        // Call 1 = Tier 1 batch CNPJ lookup; subsequent name lookup returns no match for B2C company.
        if (queryCall === 1) {
          return [
            {
              cnpj: "11222333000181",
              situation: "02",
              tradeName: "Logistica Alpha",
              legalName: "ALPHA LOGISTICA LTDA",
              mainCnae: "4930202",
              size: "demais",
              cityName: "Sao Paulo",
              state: "SP",
              website: "https://alphalog.com.br",
              emailDomain: "alphalog.com.br",
              headOffice: true,
            },
            {
              cnpj: "11444777000161",
              situation: "08",
              tradeName: "Antiga Ltda",
              legalName: "ANTIGA COMERCIO LTDA",
              mainCnae: "4711302",
              size: "me",
              cityName: "Curitiba",
              state: "PR",
              website: null,
              emailDomain: null,
              headOffice: true,
            },
          ];
        }
        return [];
      }),
    };

    const result = await previewImportAccounts(prisma as never, "space-1", [
      {
        name: "Alpha Logistica",
        cnpj: "11.222.333/0001-81",
        contactName: "Maria Silva",
        contactEmail: "maria@alphalog.com.br",
      },
      {
        name: "Existing Corp",
        domain: "existing.com.br",
        contactName: "Joao",
      },
      {
        name: "Antiga Ltda",
        cnpj: "11.444.777/0001-61",
      },
      {
        name: "Clinica B2C Sem CNPJ",
        state: "RJ",
      },
      {
        name: "",
      },
    ]);

    expect(result.summary).toEqual({
      total: 5,
      receitaActive: 1,
      receitaInactive: 1,
      existingAccounts: 1,
      notFoundReceita: 1,
      invalid: 1,
      contactsTotal: 2,
    });

    const alpha = result.items[0]!;
    expect(alpha.status).toBe("receita_active");
    expect(alpha.matchedBy).toBe("cnpj");
    expect(alpha.enrichedRow.domain).toBe("alphalog.com.br");
    expect(alpha.enrichedRow.city).toBe("Sao Paulo");
    expect(alpha.enrichedRow.state).toBe("SP");
    expect(alpha.enrichedRow.contactName).toBe("Maria Silva");

    expect(result.items[1]?.status).toBe("existing_account");
    expect(result.items[2]?.status).toBe("receita_inactive");
    expect(result.items[3]?.status).toBe("not_found_receita");
    expect(result.items[4]?.status).toBe("invalid");
    expect(result.items[4]?.reason).toBe("Missing name");
  });
});
