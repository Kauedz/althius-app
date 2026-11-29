import type {
  CommitteeCapability,
  CommitteeProviderChoice,
  CommitteeProviders,
} from "@althius/contracts";
import { CommitteeProvidersSchema } from "@althius/contracts";

export type CommitteeMethodId = CommitteeCapability;
export type CommitteeProviderId =
  | "althius"
  | "apollo"
  | "clay"
  | "hunter"
  | "lusha"
  | "tomba"
  | "treg"
  | "kipflow"
  | "speedio";
export type CommitteeChoice = CommitteeProviderChoice;

export const COMMITTEE_APP_PROVIDERS = [
  "apollo",
  "clay",
  "hunter",
  "lusha",
  "tomba",
  "treg",
  "kipflow",
  "speedio",
] as const;
export type CommitteeAppId = (typeof COMMITTEE_APP_PROVIDERS)[number];

/**
 * G28: Committee search runs strictly via user-connected providers (Apollo, Clay, Hunter, Lusha, Tomba via Composio,
 * or the workspace's own API credentials for Treg.to, Kipflow or Speedio). Public records (CNPJ / partners)
 * remain free public data.
 */
export const COMMITTEE_METHODS: ReadonlyArray<{
  id: CommitteeMethodId;
  providers: readonly CommitteeProviderId[];
  combine: boolean;
}> = [
  {
    id: "profiles",
    providers: ["apollo", "clay", "lusha", "tomba", "treg", "kipflow", "speedio"],
    combine: true,
  },
  {
    id: "emails",
    providers: ["apollo", "clay", "hunter", "lusha", "tomba", "treg", "kipflow", "speedio"],
    combine: true,
  },
  { id: "public", providers: ["althius"], combine: false },
  {
    id: "phones",
    providers: ["apollo", "clay", "lusha", "tomba", "treg", "speedio"],
    combine: true,
  },
];

export function choiceFor(
  providers: CommitteeProviders,
  method: CommitteeMethodId,
): CommitteeChoice {
  const saved = providers[method];
  if (method === "public") return saved ?? "althius";
  if (!saved || saved === "althius") return "all";
  // A provider the screen no longer offers (one saved earlier) counts as every connected one.
  const offered = COMMITTEE_METHODS.find((item) => item.id === method)?.providers ?? [];
  if (saved !== "all" && saved !== "none" && !offered.includes(saved as CommitteeProviderId)) {
    return "all";
  }
  return saved;
}

export function chosenCommitteeProviders(
  providers: CommitteeProviders,
  connected: ReadonlySet<string>,
): Record<CommitteeMethodId, CommitteeProviderId[]> {
  const out = { profiles: [], emails: [], public: [], phones: [] } as Record<
    CommitteeMethodId,
    CommitteeProviderId[]
  >;
  for (const method of COMMITTEE_METHODS) {
    const choice = choiceFor(providers, method.id);
    const available = method.providers.filter(
      (provider) => provider === "althius" || connected.has(provider),
    );
    if (choice === "all") out[method.id] = available.slice();
    else if (choice === "none") out[method.id] = [];
    else if (choice === "althius") out[method.id] = method.id === "public" ? ["althius"] : [];
    else {
      const picked = available.find((provider) => provider === choice);
      out[method.id] = picked ? [picked] : [];
    }
  }
  return out;
}

export function committeeProvidersKey(spaceId: string): string {
  return `althius:committee-providers:${spaceId}`;
}

export function readCommitteeProviders(spaceId: string): CommitteeProviders {
  try {
    const raw = window.localStorage.getItem(committeeProvidersKey(spaceId));
    if (!raw) return {};
    return CommitteeProvidersSchema.parse(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function writeCommitteeProviders(spaceId: string, providers: CommitteeProviders): void {
  try {
    window.localStorage.setItem(committeeProvidersKey(spaceId), JSON.stringify(providers));
  } catch {
    return;
  }
}
