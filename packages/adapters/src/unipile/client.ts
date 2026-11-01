// The single Unipile HTTP client: whoever talks to the API goes through here. It owns what every call shares: the
// address, the key in the header, JSON or multipart, the timeout and the classification of the error (a definite
// refusal with its reason, or uncertain). It knows no route and no send rule: that belongs to the bridge. The key
// never reaches a log or an error message.
import type { ZodType, z } from "zod";
import { readResponse } from "./common.js";
import {
  classifyHttpFailure,
  classifyProviderError,
  UnipileChatRequestError,
  UnipileRequestError,
  UnipileUnreadableResponse,
} from "./errors.js";

/** How long a call waits before aborting, when the caller sets no limit of its own. */
export const DEFAULT_TIMEOUT_MS = 30_000;

/** Retry-After in seconds or as an HTTP date; absent or unreadable, null. */
export function retryAfterSeconds(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  if (/^\d+$/.test(value.trim())) return Number(value.trim());
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - now) / 1000));
}

export interface UnipileClientOptions {
  /** `https://api.unipile.com` for v2. */
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "DELETE";
  /** JSON body. */
  json?: unknown;
  query?: Record<string, string | number | undefined>;
  headers?: Record<string, string>;
  /** The caller's signal; it counts together with the client's timeout. */
  signal?: AbortSignal | undefined;
  /** What is accepted back (attachments download any type). */
  accept?: string;
}

export interface UnipileClient {
  readonly baseUrl: string;
  /** A 2xx response, or a typed error. */
  request(path: string, options?: RequestOptions): Promise<Response>;
  /** The JSON body of a 2xx response, read with the schema (or raw, without one). Unreadable is uncertain. */
  json(path: string, options?: RequestOptions): Promise<unknown>;
  json<S extends ZodType>(
    path: string,
    options: RequestOptions | undefined,
    schema: S,
  ): Promise<z.output<S>>;
  /**
   * Downloads a file, by API path or whole URL. The key only goes when the address is the connection's: a URL of
   * another origin (one that came in an event) is downloaded without it, so the key never leaves for an address
   * that is not Unipile's.
   */
  bytes(
    target: string,
    options?: { signal?: AbortSignal },
  ): Promise<{ bytes: Uint8Array; contentType: string | null }>;
}

export function createUnipileClient(options: UnipileClientOptions): UnipileClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function request(path: string, opts: RequestOptions = {}): Promise<Response> {
    const query = Object.entries(opts.query ?? {}).filter(([, value]) => value !== undefined);
    const url =
      baseUrl +
      path +
      (query.length
        ? `?${new URLSearchParams(query.map(([key, value]) => [key, String(value)]))}`
        : "");
    const headers: Record<string, string> = {
      "X-API-KEY": options.apiKey,
      accept: opts.accept ?? "application/json",
      ...(opts.json !== undefined ? { "content-type": "application/json" } : {}),
      ...opts.headers,
    };
    const body = opts.json !== undefined ? JSON.stringify(opts.json) : undefined;
    const timeout = AbortSignal.timeout(timeoutMs);
    const upstream = await fetchImpl(url, {
      method: opts.method ?? (body === undefined ? "GET" : "POST"),
      headers,
      ...(body !== undefined ? { body } : {}),
      signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
    });
    if (upstream.ok) return upstream;
    // The body of a refusal only serves to find the reason; nothing of it reaches a log beyond the code.
    const definite = classifyHttpFailure(upstream.status) === "definite_refusal";
    const text = definite ? await upstream.text().catch(() => "") : "";
    throw new UnipileChatRequestError(
      upstream.status,
      retryAfterSeconds(upstream.headers.get("retry-after")),
      definite ? classifyProviderError(upstream.status, text.slice(0, 2000)) : null,
    );
  }

  async function json(path: string, opts?: RequestOptions, schema?: ZodType): Promise<unknown> {
    const upstream = await request(path, opts);
    const data: unknown = await upstream.json().catch(() => {
      throw new UnipileUnreadableResponse();
    });
    return schema ? readResponse(schema, data) : data;
  }

  async function bytes(target: string, opts: { signal?: AbortSignal } = {}) {
    const absolute = /^https?:\/\//i.test(target);
    const url = absolute ? new URL(target) : null;
    const sameOrigin = !url || url.origin === new URL(baseUrl).origin;
    let upstream: Response;
    if (sameOrigin) {
      upstream = await request(url ? url.pathname + url.search : target, {
        accept: "*/*",
        signal: opts.signal,
      });
    } else {
      const timeout = AbortSignal.timeout(timeoutMs);
      upstream = await fetchImpl(target, {
        headers: { accept: "*/*" },
        signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
      });
      if (!upstream.ok) {
        throw new UnipileRequestError(
          upstream.status,
          retryAfterSeconds(upstream.headers.get("retry-after")),
        );
      }
    }
    return {
      bytes: new Uint8Array(await upstream.arrayBuffer()),
      contentType: upstream.headers.get("content-type"),
    };
  }

  return { baseUrl, request, json, bytes } as UnipileClient;
}
