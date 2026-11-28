import type {
  CompanyBaseFilter,
  DescobertaAddTagInput,
  DescobertaAddTagOutput,
  DescobertaCatalogOutput,
  DescobertaCompany,
  DescobertaMapBucketSchema,
  DescobertaRemoveTagInput,
  DescobertaRemoveTagOutput,
  DescobertaScanSignalsInput,
  DescobertaScanSignalsOutput,
  DescobertaTaggedOutput,
  DescobertaTagListOutput,
} from "@althius/contracts";
import { descobertaCatalog, descobertaCnaeOptions } from "@althius/contracts";
import { useQuery } from "@tanstack/react-query";
import type * as z from "zod";
import { rpc, selectedSpaceId } from "../../lib/rpc";

export type DescobertaCatalogData = z.infer<typeof DescobertaCatalogOutput>;
export type DescobertaUfBucket = z.infer<typeof DescobertaMapBucketSchema>;

export interface DescobertaSearchPage {
  items: DescobertaCompany[];
  nextCursor: string | null;
  total?: number;
  totalIsExact: boolean;
  totalIsLowerBound?: boolean;
}

export type DescobertaOptionsField = "cities" | "cnaes" | "legalNatures" | "partnerQualifications";

const PARTNER_QUALIFICATION_FALLBACK = [
  { value: "49", label: "49 — Sócio-Administrador" },
  { value: "22", label: "22 — Sócio" },
  { value: "05", label: "05 — Administrador" },
  { value: "10", label: "10 — Diretor" },
  { value: "16", label: "16 — Presidente" },
  { value: "37", label: "37 — Sócio Pessoa Jurídica Domiciliado no Exterior" },
  { value: "38", label: "38 — Sócio Pessoa Física Residente no Exterior" },
] as const;

/**
 * Typed adapter for `POST /rpc/descoberta/*` (`docs/descoberta-api.md`).
 * Uses the live oRPC client in production and degrades cleanly without inventing company data
 * if a test environment omits `rpc.descoberta`.
 */
export const descobertaApi = {
  async catalog(): Promise<DescobertaCatalogData> {
    if (typeof rpc.descoberta?.catalog === "function") {
      return rpc.descoberta.catalog();
    }
    return descobertaCatalog([]);
  },

  async options(input: {
    field: DescobertaOptionsField;
    state?: string;
    query?: string;
    limit?: number;
  }): Promise<Array<{ value: string; label: string; count?: number }>> {
    if (typeof rpc.descoberta?.options === "function") {
      const result = await rpc.descoberta.options({
        field: input.field,
        ...(input.state ? { state: input.state } : {}),
        ...(input.query ? { query: input.query } : {}),
        limit: input.limit ?? 50,
      });
      if (result.options.length > 0 || input.field !== "partnerQualifications") {
        return result.options;
      }
    }
    if (input.field === "cnaes") {
      return descobertaCnaeOptions(input.query, input.limit ?? 50);
    }
    if (input.field === "partnerQualifications") {
      const needle = (input.query ?? "").trim().toLowerCase();
      return PARTNER_QUALIFICATION_FALLBACK.filter(
        (opt) => !needle || opt.label.toLowerCase().includes(needle),
      );
    }
    return [];
  },

  async search(input: {
    filters: CompanyBaseFilter;
    limit: number;
    cursor?: string;
  }): Promise<DescobertaSearchPage> {
    if (typeof rpc.descoberta?.search === "function") {
      return rpc.descoberta.search({
        filters: input.filters,
        limit: input.limit,
        ...(input.cursor ? { cursor: input.cursor } : {}),
      });
    }
    return { items: [], nextCursor: null, total: 0, totalIsExact: true };
  },

  async ufAggregates(filters: CompanyBaseFilter): Promise<DescobertaUfBucket[]> {
    if (typeof rpc.descoberta?.mapAggregates === "function") {
      const res = await rpc.descoberta.mapAggregates({ filters, level: "uf" });
      return res.buckets;
    }
    return [];
  },

  async scanSignals(input: DescobertaScanSignalsInput): Promise<DescobertaScanSignalsOutput> {
    if (typeof rpc.descoberta?.scanSignals === "function") {
      return rpc.descoberta.scanSignals(input);
    }
    return { roundId: null, cnpjs: [], indexHits: [], pendingLiveCount: 0, estimatedCredits: 0 };
  },

  async listTags(cnpjs?: readonly string[]): Promise<DescobertaTagListOutput> {
    if (typeof rpc.descoberta?.listTags === "function") {
      return rpc.descoberta.listTags(cnpjs ? { cnpjs: [...cnpjs] } : undefined);
    }
    return { tagsByCnpj: {}, availableTags: [] };
  },

  async addTag(input: DescobertaAddTagInput): Promise<DescobertaAddTagOutput> {
    if (typeof rpc.descoberta?.addTag === "function") {
      return rpc.descoberta.addTag(input);
    }
    return { added: 0 };
  },

  async removeTag(input: DescobertaRemoveTagInput): Promise<DescobertaRemoveTagOutput> {
    if (typeof rpc.descoberta?.removeTag === "function") {
      return rpc.descoberta.removeTag(input);
    }
    return { removed: 0 };
  },

  async listTagged(tag?: string): Promise<DescobertaTaggedOutput> {
    if (typeof rpc.descoberta?.listTagged === "function") {
      return rpc.descoberta.listTagged(tag ? { tag } : undefined);
    }
    return { tags: [], companies: [] };
  },
};

export function useDescobertaCatalog() {
  const space = selectedSpaceId() ?? "default";
  return useQuery({
    queryKey: ["descoberta", "catalog", space],
    queryFn: () => descobertaApi.catalog(),
    staleTime: 5 * 60_000,
  });
}

export function useDescobertaSearch(input: {
  filters: CompanyBaseFilter;
  limit: number;
  cursor?: string;
  enabled?: boolean;
}) {
  const space = selectedSpaceId() ?? "default";
  return useQuery({
    queryKey: ["descoberta", "search", space, input.filters, input.limit, input.cursor ?? null],
    queryFn: () =>
      descobertaApi.search({
        filters: input.filters,
        limit: input.limit,
        ...(input.cursor ? { cursor: input.cursor } : {}),
      }),
    enabled: input.enabled ?? true,
    placeholderData: (previous) => previous,
  });
}

export function useDescobertaOptions(input: {
  field: DescobertaOptionsField;
  state?: string;
  query?: string;
  limit?: number;
  enabled?: boolean;
}) {
  const space = selectedSpaceId() ?? "default";
  return useQuery({
    queryKey: [
      "descoberta",
      "options",
      space,
      input.field,
      input.state ?? null,
      input.query ?? "",
      input.limit ?? 50,
    ],
    queryFn: () => descobertaApi.options(input),
    enabled:
      (input.enabled ?? true) && (input.field !== "cities" || Boolean(input.state?.length === 2)),
    staleTime: 60_000,
  });
}

export function useDescobertaUfAggregates(filters: CompanyBaseFilter, enabled: boolean) {
  const space = selectedSpaceId() ?? "default";
  return useQuery({
    queryKey: ["descoberta", "ufAggregates", space, filters],
    queryFn: () => descobertaApi.ufAggregates(filters),
    enabled,
    staleTime: 60_000,
  });
}

export function useDescobertaTags(cnpjs: readonly string[], enabled: boolean) {
  const space = selectedSpaceId() ?? "default";
  const key = cnpjs.join(",");
  return useQuery({
    queryKey: ["descoberta", "tags", space, key],
    queryFn: () => descobertaApi.listTags(cnpjs.length > 0 ? cnpjs : undefined),
    enabled,
    staleTime: 30_000,
  });
}
