import type { Actor, DescobertaCompany } from "@althius/contracts";
import * as dbModule from "@althius/db";
import { createRouterClient } from "@orpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

vi.mock("@althius/db", async (original) => ({
  ...(await original<typeof dbModule>()),
  searchDescoberta: vi.fn(),
  countDescoberta: vi.fn(),
  accountCnpjRoots: vi.fn(async () => []),
}));

const actor: Actor = {
  spaceId: "space-1",
  userId: "user-1",
  email: "owner@example.test",
  isDeploymentOwner: false,
};

const company = {
  cnpj: "11222333000181",
  root: "11222333",
  legalName: "ACME LTDA",
  tradeName: "Acme",
  headOffice: true,
  cnae: "4781400",
  state: "SP",
  city: "São Paulo",
  cityCode: "7107",
  district: null,
  postalCode: null,
  street: null,
  number: null,
  openedAt: null,
  capital: null,
  size: null,
  simples: null,
  mei: null,
  latitude: null,
  longitude: null,
  geoPrecision: "municipality",
  trafficBand: "top100k",
  techs: ["shopify", "gtm"],
} as DescobertaCompany;

function client() {
  return createRouterClient(
    createRouter({
      prisma: {},
      env: { webOrigin: "https://app.test", adminEmails: ["owner@example.test"] },
      accountEvents: { notify: vi.fn(async () => {}), follow: vi.fn() },
    } as unknown as RouterDeps),
    { context: { actor } },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(dbModule.searchDescoberta).mockResolvedValue({ items: [company], nextCursor: null });
  vi.mocked(dbModule.countDescoberta).mockResolvedValue({ total: 1, exact: true });
});

describe("descoberta.search by site audience and technology", () => {
  it("hands the filters to the search and the count, and returns the audience and technologies of each company", async () => {
    const result = await client().descoberta.search({
      filters: {
        trafficBand: ["top10k", "top100k"],
        techs: ["shopify", "wordpress"],
        hasWebsiteSignals: true,
      },
      limit: 20,
    });
    const asked = expect.objectContaining({
      trafficBand: ["top10k", "top100k"],
      techs: ["shopify", "wordpress"],
      hasWebsiteSignals: true,
    });
    expect(dbModule.searchDescoberta).toHaveBeenCalledWith(expect.anything(), asked, undefined);
    expect(dbModule.countDescoberta).toHaveBeenCalledWith(expect.anything(), asked);
    expect(result.items[0]).toMatchObject({ trafficBand: "top100k", techs: ["shopify", "gtm"] });
  });

  it("sends nothing about them when they are not asked for", async () => {
    await client().descoberta.search({ filters: { hasWebsite: true }, limit: 20 });
    const [, query] = vi.mocked(dbModule.searchDescoberta).mock.calls[0]!;
    expect(query).not.toHaveProperty("trafficBand");
    expect(query).not.toHaveProperty("techs");
    expect(query).not.toHaveProperty("hasWebsiteSignals");
  });

  it("refuses a band or a technology outside the catalog", async () => {
    await expect(
      client().descoberta.search({
        filters: { trafficBand: ["top5"] as never },
        limit: 20,
      }),
    ).rejects.toBeTruthy();
    await expect(
      client().descoberta.search({ filters: { techs: ["flash"] as never }, limit: 20 }),
    ).rejects.toBeTruthy();
    expect(dbModule.searchDescoberta).not.toHaveBeenCalled();
  });
});
