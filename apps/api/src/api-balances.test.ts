import { beforeEach, describe, expect, it, vi } from "vitest";

const isAdmin = vi.hoisted(() => vi.fn());
const collectProviderBalances = vi.hoisted(() => vi.fn());
const metaAdLibraryTokenFromEnv = vi.hoisted(() => vi.fn());

vi.mock("./admins.js", () => ({ isAdmin: (...args: unknown[]) => isAdmin(...args) }));
vi.mock("@althius/adapters", () => ({
  collectProviderBalances: (...args: unknown[]) => collectProviderBalances(...args),
  metaAdLibraryTokenFromEnv: (...args: unknown[]) => metaAdLibraryTokenFromEnv(...args),
  SEARXNG_DEFAULT_URL: "http://searxng:8080",
}));

import { listApiBalancesAsAdmin } from "./api-balances.js";

describe("listApiBalancesAsAdmin", () => {
  beforeEach(() => {
    isAdmin.mockReset();
    collectProviderBalances.mockReset();
    metaAdLibraryTokenFromEnv.mockReset();
  });

  it("rejects non-admins", async () => {
    isAdmin.mockResolvedValue(false);
    await expect(
      listApiBalancesAsAdmin({ prisma: {} as never, env: {} as never }, "user-1"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(collectProviderBalances).not.toHaveBeenCalled();
  });

  it("returns provider rows for an admin and never includes the token values", async () => {
    isAdmin.mockResolvedValue(true);
    metaAdLibraryTokenFromEnv.mockReturnValue("meta-secret");
    collectProviderBalances.mockImplementation(
      async (input: { apifyToken?: string; metaToken?: string }) => {
        expect(input.apifyToken).toBe("apify-secret");
        expect(input.metaToken).toBe("meta-secret");
        return {
          fetchedAt: "2026-11-26T12:00:00.000Z",
          warning: true,
          providers: [
            { id: "apify", name: "Apify", configured: true, status: "exhausted", warning: true },
            {
              id: "meta_ad_library",
              name: "Meta Ad Library",
              configured: true,
              status: "sem_acesso",
              warning: true,
            },
          ],
        };
      },
    );
    const report = await listApiBalancesAsAdmin(
      {
        prisma: {} as never,
        env: {} as never,
        secondEnrichment: {
          configured: async () => true,
          save: async () => undefined,
          remove: async () => undefined,
          resolve: async () => "apify-secret",
        },
      },
      "admin-1",
      { env: { META_AD_LIBRARY_ACCESS_TOKEN: "meta-secret" } },
    );
    const dumped = JSON.stringify(report);
    expect(dumped).not.toContain("apify-secret");
    expect(dumped).not.toContain("meta-secret");
    const passed = collectProviderBalances.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(passed).not.toHaveProperty("lushaToken");
    expect(passed).not.toHaveProperty("tombaToken");
    expect(passed).not.toHaveProperty("hunterToken");
    expect(passed).not.toHaveProperty("apolloToken");
    expect(report.providers.find((row) => row.id === "apify")?.status).toBe("exhausted");
    expect(report.providers.find((row) => row.id === "meta_ad_library")?.status).toBe("sem_acesso");
    expect(isAdmin).toHaveBeenCalledWith(expect.anything(), "admin-1");
  });
});
