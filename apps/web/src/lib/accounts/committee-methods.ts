import type {
  CommitteeCapability,
  CommitteeProviderChoice,
  CommitteeProviders,
} from "@althius/contracts";
import { CommitteeProvidersSchema } from "@althius/contracts";

export type CommitteeMethodId = CommitteeCapability;
export type CommitteeProviderId = "althius" | "apollo" | "clay" | "hunter";
export type CommitteeChoice = CommitteeProviderChoice;

export const COMMITTEE_METHODS: ReadonlyArray<{
  id: CommitteeMethodId;
  providers: readonly CommitteeProviderId[];
  combine: boolean;
}> = [
  { id: "profiles", providers: ["althius", "apollo", "clay"], combine: true },
  { id: "emails", providers: ["althius", "apollo", "clay", "hunter"], combine: true },
  { id: "public", providers: ["althius"], combine: false },
  { id: "phones", providers: ["althius", "apollo", "clay"], combine: true },
];

export const COMMITTEE_APP_PROVIDERS = ["apollo", "clay", "hunter"] as const;
export type CommitteeAppId = (typeof COMMITTEE_APP_PROVIDERS)[number];

export function choiceFor(
  providers: CommitteeProviders,
  method: CommitteeMethodId,
): CommitteeChoice {
  return providers[method] ?? "althius";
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
    else if (choice === "althius") out[method.id] = ["althius"];
    else out[method.id] = available.includes(choice) ? [choice] : [];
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
