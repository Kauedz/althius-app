import { describe, expect, it, vi } from "vitest";
import { nameMatchesReceita, repairReceitaReviewCandidates } from "./receita-review-repair.js";

describe("repairReceitaReviewCandidates", () => {
  it("restores a review row whose CNPJ is in the Receita base, without touching credits", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const prisma = {
      discoveryCandidate: {
        findMany: vi.fn(async () => [
          {
            id: "c1",
            spaceId: "ws",
            name: "ESCRITORIO CONTABIL AURORA LTDA",
            legalIdentifier: "12345678000190",
            location: { city: "São Paulo", state: "SP" },
            profile: {
              qualification: {
                bucket: "review",
                requirements: [
                  {
                    id: "cnpj",
                    group: "cadastrais",
                    state: "nao_verificado",
                    reason: "receita_nao_confirmou",
                  },
                ],
              },
            },
          },
        ]),
        updateMany,
      },
    };
    const changed = await repairReceitaReviewCandidates(prisma as never, {
      spaceId: "ws",
      lookup: async () => [
        {
          cnpj: "12345678000190",
          root: "12345678",
          headOffice: true,
          tradeName: "Aurora Contabil",
          legalName: "ESCRITORIO CONTABIL AURORA LTDA",
          openedAt: "2020-01-10",
          mainCnae: "6920601",
          secondaryCnaes: [],
          state: "SP",
          cityCode: "3550308",
          cityName: "São Paulo",
          size: "01",
          capital: 10000,
          simples: true,
          mei: false,
        } as never,
      ],
    });
    expect(changed).toBe(1);
    expect(updateMany).toHaveBeenCalled();
    const profile = (
      updateMany.mock.calls[0] as unknown as [{ data: { profile: Record<string, any> } }]
    )[0].data.profile;
    expect(profile.registryStatus).toBe("ATIVA");
    expect(profile.match.tier).toBe("high");
    expect(profile.qualification.bucket).toBe("qualified");
  });

  it("recognizes a shortened legal name", () => {
    expect(
      nameMatchesReceita("AMBEV S.A.", {
        legalName: "AMBEV S.A.",
        tradeName: "AMBEV",
      } as never),
    ).toBe(true);
  });
});

it("does not promote a Receita match to qualified while a required filter is still unverified", async () => {
  const updateMany = vi.fn(async () => ({ count: 1 }));
  const prisma = {
    discoveryCandidate: {
      findMany: vi.fn(async () => [
        {
          id: "c2",
          spaceId: "ws",
          roundId: "round-1",
          name: "Boracharia Ferrari",
          legalIdentifier: "70138626000144",
          location: { city: "São Paulo", state: "SP" },
          profile: {
            caveats: [
              {
                code: "unverified_website",
                message: "Site não encontrado; mantida para revisar.",
                source: "presenca",
              },
              {
                code: "unverified_rating",
                message: "Nota do Google não encontrada; mantida para revisar.",
                source: "google_maps",
              },
            ],
            qualification: {
              bucket: "review",
              requirements: [
                { id: "site", group: "presenca", state: "nao_verificado", reason: "nao_encontrei" },
                {
                  id: "nota",
                  group: "reputacao",
                  state: "nao_verificado",
                  reason: "nao_encontrei",
                },
              ],
            },
          },
        },
      ]),
      updateMany,
    },
    discoveryRound: {
      findMany: vi.fn(async () => [
        {
          id: "round-1",
          criteria: {
            query: "comercio",
            signal: "nova-empresa-aberta",
            hasWebsite: true,
            minRating: 4,
            country: "BR",
          },
        },
      ]),
    },
  };
  const changed = await repairReceitaReviewCandidates(prisma as never, {
    spaceId: "ws",
    lookup: async () => [
      {
        cnpj: "70138626000144",
        root: "70138626",
        headOffice: true,
        tradeName: "Boracharia Ferrari",
        legalName: "BORACHARIA FERRARI LTDA",
        openedAt: "2026-10-01",
        mainCnae: "4520001",
        secondaryCnaes: [],
        state: "SP",
        cityName: "São Paulo",
        size: "01",
        capital: 10000,
        simples: true,
        mei: false,
      } as never,
    ],
  });
  expect(changed).toBe(1);
  const profile = (
    updateMany.mock.calls[0] as unknown as [{ data: { profile: Record<string, any> } }]
  )[0].data.profile;
  expect(profile.match.tier).toBe("high");
  expect(profile.qualification.bucket).toBe("review");
  expect(profile.caveats.some((item: { code: string }) => item.code === "unverified_website")).toBe(
    true,
  );
});
