/**
 * The ways a committee search can look, and who does each one. Which provider serves which method is a product
 * decision: change it here and nowhere else. "althius" is the platform's own intelligence, always available and
 * covered by credits; the others are apps the workspace connects itself, so they can be named. The platform looks
 * first; an app is there for what it did not find, and may serve any kind of detail.
 */
export type CommitteeMethodId = "profiles" | "emails" | "public" | "phones";
export type CommitteeProviderId = "althius" | "apollo" | "clay";

export const COMMITTEE_METHODS: ReadonlyArray<{
  id: CommitteeMethodId;
  providers: readonly CommitteeProviderId[];
}> = [
  { id: "profiles", providers: ["althius", "apollo"] },
  { id: "emails", providers: ["althius", "clay", "apollo"] },
  { id: "public", providers: ["althius"] },
  { id: "phones", providers: ["althius", "apollo"] },
];

/** The apps a method may use that the workspace has to connect, in the order the method lists them. */
export const COMMITTEE_APP_PROVIDERS = ["apollo", "clay"] as const;
export type CommitteeAppId = (typeof COMMITTEE_APP_PROVIDERS)[number];

/** The choice is stored as what the person switched off, so a newly connected app is on until they say otherwise. */
export type CommitteeOptOut = ReadonlySet<string>;

const key = (method: CommitteeMethodId, provider: CommitteeProviderId) => `${method}:${provider}`;

export function toggleCommitteeProvider(
  optOut: CommitteeOptOut,
  method: CommitteeMethodId,
  provider: CommitteeProviderId,
): Set<string> {
  const next = new Set(optOut);
  const id = key(method, provider);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** What a search will use: for each method, the providers that are available and not switched off. */
export function chosenCommitteeProviders(
  optOut: CommitteeOptOut,
  connected: ReadonlySet<string>,
): Record<CommitteeMethodId, CommitteeProviderId[]> {
  const out = { profiles: [], emails: [], public: [], phones: [] } as Record<
    CommitteeMethodId,
    CommitteeProviderId[]
  >;
  for (const method of COMMITTEE_METHODS) {
    out[method.id] = method.providers.filter(
      (provider) =>
        (provider === "althius" || connected.has(provider)) &&
        !optOut.has(key(method.id, provider)),
    );
  }
  return out;
}

export function isCommitteeProviderOn(
  optOut: CommitteeOptOut,
  connected: ReadonlySet<string>,
  method: CommitteeMethodId,
  provider: CommitteeProviderId,
): boolean {
  return (provider === "althius" || connected.has(provider)) && !optOut.has(key(method, provider));
}
