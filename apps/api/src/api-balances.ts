import {
  collectProviderBalances,
  type ProviderBalanceReport,
  metaAdLibraryTokenFromEnv,
  SEARXNG_DEFAULT_URL,
} from "@althius/adapters";
import { ORPCError } from "@orpc/server";
import { isAdmin } from "./admins.js";
import type { RouterDeps } from "./router.js";

type Deps = Pick<RouterDeps, "prisma" | "env" | "secondEnrichment">;

async function requireAdmin(deps: Deps, userId: string): Promise<void> {
  if (!(await isAdmin(deps, userId))) throw new ORPCError("FORBIDDEN", { message: "Admins only" });
}

/**
 * Live balance and health of the deployment's data APIs, for the operator console.
 * Never returns or logs secrets.
 */
export async function listApiBalancesAsAdmin(
  deps: Deps,
  userId: string,
  options: { fetch?: typeof fetch; env?: NodeJS.Dict<string>; now?: Date } = {},
): Promise<ProviderBalanceReport> {
  await requireAdmin(deps, userId);
  const env = options.env ?? process.env;
  const apifyToken =
    (deps.secondEnrichment && "resolve" in deps.secondEnrichment
      ? await (
          deps.secondEnrichment as { resolve?: () => Promise<string | undefined> }
        ).resolve?.()
      : undefined) ?? env.APIFY_TOKEN?.trim() ?? env.APIFY_API_TOKEN?.trim();
  return collectProviderBalances({
    apifyToken,
    metaToken: metaAdLibraryTokenFromEnv(env),
    firecrawlBaseUrl: env.FIRECRAWL_BASE_URL?.trim() || "http://firecrawl:3002",
    searxngBaseUrl: env.SEARXNG_URL?.trim() || SEARXNG_DEFAULT_URL,
    lushaToken: env.LUSHA_API_KEY,
    tombaToken: env.TOMBA_API_KEY,
    tombaSecret: env.TOMBA_SECRET ?? env.TOMBA_API_SECRET,
    hunterToken: env.HUNTER_API_KEY,
    apolloToken: env.APOLLO_API_KEY,
    fetch: options.fetch,
    now: options.now,
  });
}
