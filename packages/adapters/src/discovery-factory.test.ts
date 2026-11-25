import type { DiscoveryCriteria } from "@althius/contracts";
import { describe, expect, it, vi } from "vitest";
import { withOpenSourceFallback } from "./discovery-factory.js";
import type { DiscoveryProvider } from "./discovery-provider.js";

describe("discovery fallback", () => {
  it("does not remove a required signal when its source fails", async () => {
    const sourceError = new Error("Meta Ads Library is unavailable");
    const primary: DiscoveryProvider = {
      search: vi.fn(async () => {
        throw sourceError;
      }),
    };
    const fallback: DiscoveryProvider = {
      search: vi.fn(async () => [{ name: "Unverified company" }]),
    };
    const provider = withOpenSourceFallback(primary, fallback);
    const criteria: DiscoveryCriteria = { country: "BR", signal: "anuncios-meta" };

    await expect(provider.search(criteria, 10)).rejects.toBe(sourceError);
    expect(primary.search).toHaveBeenCalledWith(criteria, 10, undefined, undefined, undefined);
    expect(fallback.search).not.toHaveBeenCalled();
  });

  it("keeps the existing fallback for searches without an external signal", async () => {
    const sourceError = new Error("Paid source is unavailable");
    const primary: DiscoveryProvider = {
      search: vi.fn(async () => {
        throw sourceError;
      }),
    };
    const fallback: DiscoveryProvider = {
      search: vi.fn(async () => [{ name: "Registry-confirmed company" }]),
    };
    const provider = withOpenSourceFallback(primary, fallback);
    const criteria: DiscoveryCriteria = { country: "BR", state: "SP", cnaes: ["6920601"] };
    const scope = { spaceId: "space-1", target: 10 };

    await expect(provider.search(criteria, 10, undefined, undefined, scope)).resolves.toEqual([
      { name: "Registry-confirmed company" },
    ]);
    expect(fallback.search).toHaveBeenCalledWith(criteria, 10, undefined, undefined, scope);
  });
});
