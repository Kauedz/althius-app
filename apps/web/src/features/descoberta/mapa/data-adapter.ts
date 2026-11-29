import type { RpcClient } from "../../../lib/rpc";
import { rpc } from "../../../lib/rpc";
import type {
  DescobertaMapAdapter,
  DescobertaMapAggregatesInput,
  DescobertaMapPointsInput,
  DescobertaRadarInput,
} from "./types";

/**
 * Live production adapter backed by the oRPC procedures documented in `docs/descoberta-api.md`:
 * - `POST /rpc/descoberta/mapAggregates`
 * - `POST /rpc/descoberta/mapPoints`
 * - `POST /rpc/descoberta/radar`
 * - `POST /rpc/descoberta/geoCoverage`
 * - `POST /rpc/descoberta/corridor`, `listQuota`, `addToList`
 */
export function createRpcDescobertaMapAdapter(client: RpcClient = rpc): DescobertaMapAdapter {
  return {
    mapAggregates(input: DescobertaMapAggregatesInput, signal?: AbortSignal) {
      return client.descoberta.mapAggregates(input, { signal });
    },
    mapPoints(input: DescobertaMapPointsInput, signal?: AbortSignal) {
      return client.descoberta.mapPoints(input, { signal });
    },
    radar(input: DescobertaRadarInput, signal?: AbortSignal) {
      return client.descoberta.radar(input, { signal });
    },
    geoCoverage(signal?: AbortSignal) {
      return client.descoberta.geoCoverage(undefined, { signal });
    },
    corridor(input, signal?: AbortSignal) {
      return client.descoberta.corridor(input, { signal });
    },
    listQuota(signal?: AbortSignal) {
      return client.descoberta.listQuota(undefined, { signal });
    },
    addToList(input) {
      return client.descoberta.addToList(input);
    },
  };
}

/**
 * Default adapter used by `<DescobertaMapaTab />`. Always returns the real oRPC adapter in
 * production builds — synthetic mock data is never enabled or imported in production.
 */
export function defaultDescobertaMapAdapter(): DescobertaMapAdapter {
  return createRpcDescobertaMapAdapter();
}
