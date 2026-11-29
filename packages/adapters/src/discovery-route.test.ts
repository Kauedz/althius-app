import { DiscoveryCriteriaSchema } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  APIFY_DISCOVERY_NOT_CONNECTED,
  companyOfGupyJob,
  createComposioApifyJobsDiscovery,
  gupyDiscoveryInput,
  routeDiscovery,
} from "./composio-apify-discovery.js";
import type { DiscoveryProvider } from "./discovery-provider.js";

const provider = (): DiscoveryProvider => ({ search: vi.fn(async () => []) });
/** The Federal Revenue's base, holding the states it was imported for. */
const base = (holds: boolean) => ({ ...provider(), covers: vi.fn(async () => holds) });

describe("where a search goes", () => {
  const route = () => {
    const dataService = provider();
    const apify = provider();
    const registryBase = base(false);
    return {
      dataService,
      apify,
      registryBase,
      router: routeDiscovery({ dataService, apify, registryBase }),
    };
  };

  it("goes to the Federal Revenue's base when the search asks for it, and to the map otherwise", async () => {
    const both = route();
    await both.router.search(
      DiscoveryCriteriaSchema.parse({ cnaes: ["0111301"], state: "RS", via: "registry" }),
      5,
    );
    expect(both.registryBase.search).toHaveBeenCalledOnce();
    await both.router.search(DiscoveryCriteriaSchema.parse({ cnaes: ["0111301"] }), 5);
    expect(both.dataService.search).toHaveBeenCalledOnce();
    await both.router.search(DiscoveryCriteriaSchema.parse({ query: "x", via: "apify" }), 5);
    expect(both.apify.search).toHaveBeenCalledOnce();
  });

  it("sends a signal to the source of its recipe: the registry, public contracts or BNDES", async () => {
    const dataService = provider();
    const registryBase = base(false);
    const tenders = provider();
    const bndes = provider();
    const router = routeDiscovery({ dataService, apify: provider(), registryBase, tenders, bndes });
    const signal = (id: string) => DiscoveryCriteriaSchema.parse({ signal: id, state: "RS" });
    await router.search(signal("nova-empresa-aberta"), 5);
    expect(registryBase.search).toHaveBeenCalledOnce();
    await router.search(signal("licitacoes"), 5);
    expect(tenders.search).toHaveBeenCalledOnce();
    await router.search(signal("financiamento-bndes-finep"), 5);
    expect(bndes.search).toHaveBeenCalledOnce();
    await router.search(signal("abertura-de-vagas"), 5);
    expect(dataService.search).not.toHaveBeenCalled();
  });

  it("sends a search by ads to the ads source, and finds nothing where this deployment has none", async () => {
    const dataService = provider();
    const ads = provider();
    const signal = DiscoveryCriteriaSchema.parse({ signal: "anuncios-meta", query: "fretes" });
    await routeDiscovery({ dataService, apify: provider(), ads }).search(signal, 5);
    expect(ads.search).toHaveBeenCalledOnce();
    expect(await routeDiscovery({ dataService, apify: provider() }).search(signal, 5)).toEqual([]);
    expect(dataService.search).not.toHaveBeenCalled();
  });

  it("drops deprecated fleet/store signals cleanly without calling paid data services", async () => {
    const dataService = provider();
    const router = routeDiscovery({ dataService, apify: provider() });
    expect(
      await router.search(DiscoveryCriteriaSchema.parse({ signal: "frota", state: "SP" }), 5),
    ).toEqual([]);
    expect(dataService.search).not.toHaveBeenCalled();
  });

  it("sends a CNAE search that chose no source to the base once the base holds its state", async () => {
    const dataService = provider();
    const registryBase = base(true);
    const router = routeDiscovery({ dataService, apify: provider(), registryBase });
    await router.search(DiscoveryCriteriaSchema.parse({ cnaes: ["4299599"], state: "SP" }), 5);
    expect(registryBase.search).toHaveBeenCalledOnce();
    expect(dataService.search).not.toHaveBeenCalled();
  });

  it("keeps a search on the map when the person chose the map", async () => {
    const dataService = provider();
    const registryBase = base(true);
    const router = routeDiscovery({ dataService, apify: provider(), registryBase });
    await router.search(
      DiscoveryCriteriaSchema.parse({ cnaes: ["4299599"], state: "SP", via: "data_service" }),
      5,
    );
    expect(dataService.search).toHaveBeenCalledOnce();
    expect(registryBase.search).not.toHaveBeenCalled();
  });

  it("answers nothing when the base is asked for and not set up", async () => {
    const router = routeDiscovery({ dataService: provider(), apify: provider() });
    expect(
      await router.search(
        DiscoveryCriteriaSchema.parse({ cnaes: ["0111301"], state: "RS", via: "registry" }),
        5,
      ),
    ).toEqual([]);
  });

  it("abertura-de-vagas with cnaes, sizes and state never calls registryBase or the data service", async () => {
    const dataService = provider();
    const registryBase = base(true);
    const apifyJobs = provider();
    const router = routeDiscovery({ dataService, apify: provider(), registryBase, apifyJobs });
    await router.search(
      DiscoveryCriteriaSchema.parse({
        signal: "abertura-de-vagas",
        jobRoles: ["Engenheiro de processos"],
        cnaes: ["4120400"],
        sizes: ["epp"],
        state: "SP",
      }),
      5,
    );
    expect(apifyJobs.search).toHaveBeenCalledOnce();
    expect(dataService.search).not.toHaveBeenCalled();
    expect(registryBase.search).not.toHaveBeenCalled();
    expect(registryBase.covers).not.toHaveBeenCalled();
  });

  it("asks the platform's job search first, and the data service not at all when it finds companies", async () => {
    const dataService = provider();
    const apifyJobs: DiscoveryProvider = {
      search: vi.fn(async () => [
        {
          name: "Empresa Exemplo",
          city: "Campinas",
          evidence: { typeId: "abertura-de-vagas", phrase: "Vaga", source: "vagas" },
        },
      ]),
    };
    const router = routeDiscovery({ dataService, apify: provider(), apifyJobs });
    const found = await router.search(
      DiscoveryCriteriaSchema.parse({
        signal: "abertura-de-vagas",
        jobRoles: ["Engenheiro de processos"],
      }),
      5,
    );
    expect(apifyJobs.search).toHaveBeenCalledOnce();
    expect(dataService.search).not.toHaveBeenCalled();
    expect(found.map((c) => c.name)).toEqual(["Empresa Exemplo"]);
  });

  it("does not fall back to the data service when the job search finds none", async () => {
    const dataService: DiscoveryProvider = {
      search: vi.fn(async () => [
        {
          name: "Acme",
          evidence: { typeId: "abertura-de-vagas", phrase: "Vaga", source: "vagas" },
        },
      ]),
    };
    const apifyJobs: DiscoveryProvider = { search: vi.fn(async () => []) };
    const router = routeDiscovery({ dataService, apify: provider(), apifyJobs });
    const found = await router.search(
      DiscoveryCriteriaSchema.parse({
        signal: "abertura-de-vagas",
        jobRoles: ["Engenheiro de processos"],
      }),
      5,
    );
    expect(found).toEqual([]);
    expect(apifyJobs.search).toHaveBeenCalledOnce();
    expect(dataService.search).not.toHaveBeenCalled();
  });

  it("propagates a job search error and never falls back to the data service", async () => {
    const dataService = provider();
    const apifyJobs: DiscoveryProvider = {
      search: vi.fn(async () => {
        throw new Error(APIFY_DISCOVERY_NOT_CONNECTED);
      }),
    };
    const router = routeDiscovery({ dataService, apify: provider(), apifyJobs });
    await expect(
      router.search(
        DiscoveryCriteriaSchema.parse({
          signal: "abertura-de-vagas",
          jobRoles: ["Engenheiro de processos"],
        }),
        5,
      ),
    ).rejects.toThrow(APIFY_DISCOVERY_NOT_CONNECTED);
    expect(dataService.search).not.toHaveBeenCalled();
  });

  it("propagates a job search connection error and never falls back to the data service", async () => {
    const dataService = provider();
    const apifyJobs: DiscoveryProvider = {
      search: vi.fn(async () => {
        throw new Error(
          "The apify connection is no longer active. Ask the user to reconnect apify.",
        );
      }),
    };
    const router = routeDiscovery({ dataService, apify: provider(), apifyJobs });
    await expect(
      router.search(
        DiscoveryCriteriaSchema.parse({
          signal: "abertura-de-vagas",
          jobRoles: ["Engenheiro de processos"],
        }),
        5,
      ),
    ).rejects.toThrow(/connection is no longer active/);
    expect(dataService.search).not.toHaveBeenCalled();
  });
});

describe("Gupy jobs helpers", () => {
  it("gupyDiscoveryInput sets searchTerm and query to role and has no companies", () => {
    const input = gupyDiscoveryInput("Engenheiro de processos", 10);
    expect(input.searchTerm).toBe("Engenheiro de processos");
    expect(input.query).toBe("Engenheiro de processos");
    expect(input).not.toHaveProperty("companies");
    expect(input.maxResults).toBe(10);
  });

  it("companyOfGupyJob parses company row with evidence", () => {
    const company = companyOfGupyJob(
      {
        companyName: "Empresa Exemplo",
        title: "Engenheiro de processos",
        jobUrl: "https://vagas.exemplo.com.br/1",
        city: "Campinas",
      },
      "abertura-de-vagas",
    );
    expect(company).toEqual({
      name: "Empresa Exemplo",
      city: "Campinas",
      evidence: {
        typeId: "abertura-de-vagas",
        phrase: "Engenheiro de processos",
        source: "vagas",
        url: "https://vagas.exemplo.com.br/1",
      },
    });
  });

  it("deduplicates multiple postings with the same companyName into 1 company", async () => {
    async function* execute() {
      yield {
        type: "result",
        data: [
          { companyName: "Empresa Exemplo", title: "Dev Backend", city: "Campinas" },
          { companyName: "Empresa Exemplo", title: "Dev Frontend", city: "Campinas" },
        ],
      };
    }
    const jobsDiscovery = createComposioApifyJobsDiscovery({
      resolve: async () => ({ execute: execute as never }),
      connections: {
        forSpace: vi.fn(async () => ({
          userId: "user-1",
          connection: { id: "conn-1", provider: "apify", displayName: "Apify" } as never,
        })),
      },
    });
    const found = await jobsDiscovery.search(
      DiscoveryCriteriaSchema.parse({
        signal: "abertura-de-vagas",
        jobRoles: ["Dev Backend"],
      }),
      5,
      undefined,
      undefined,
      { spaceId: "ws-1" },
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.name).toBe("Empresa Exemplo");
  });
});
