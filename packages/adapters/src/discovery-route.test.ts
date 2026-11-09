import { DiscoveryCriteriaSchema } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { routeDiscovery } from "./composio-apify-discovery.js";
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
    expect(dataService.search).toHaveBeenCalledOnce();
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
});
