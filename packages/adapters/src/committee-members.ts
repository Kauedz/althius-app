import { preferMobilePhone, preferPersonalEmail } from "./committee-connected-providers.js";
import type { EnrichedMember } from "./enrichment.js";

export { preferMobilePhone, preferPersonalEmail };

const foldName = (value: string) =>
  value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();

const profileKey = (url: string | undefined) =>
  url
    ?.trim()
    .toLowerCase()
    .replace(/^https?:\/\/([a-z]{2,3}\.)?(www\.)?/, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "") || undefined;

/**
 * The people of several sources as one list: the same LinkedIn profile, then the same e-mail, then the same name is
 * the same person. A later source only fills what is missing, except that a personal e-mail or a mobile phone replaces a
 * professional one.
 */
export function mergeMembers(
  into: readonly EnrichedMember[],
  found: readonly EnrichedMember[],
): EnrichedMember[] {
  const merged = into.map((member) => ({ ...member }));
  for (const member of found) {
    const profile = profileKey(member.linkedinUrl);
    const email = member.email?.trim().toLowerCase();
    const name = foldName(member.fullName);
    const same =
      (profile ? merged.find((other) => profileKey(other.linkedinUrl) === profile) : undefined) ??
      (email ? merged.find((other) => other.email?.trim().toLowerCase() === email) : undefined) ??
      merged.find(
        (other) =>
          foldName(other.fullName) === name &&
          !(profile && other.linkedinUrl && profileKey(other.linkedinUrl) !== profile),
      );
    if (!same) {
      merged.push({ ...member });
      continue;
    }
    const slot = same as Record<string, string | undefined>;
    for (const [key, value] of Object.entries(member)) {
      if (typeof value === "string" && value && !slot[key]) slot[key] = value;
    }
    const bestEmail = preferPersonalEmail([same.email, member.email]);
    if (bestEmail) same.email = bestEmail;
    const bestPhone = preferMobilePhone([same.phone, member.phone]);
    if (bestPhone) same.phone = bestPhone;
  }
  return merged;
}

/** Whether a list already holds the people asked for, with at least half of them reachable as `reachable` says. */
export function hasEnoughPeople(
  people: readonly EnrichedMember[],
  limit: number,
  reachable: (member: EnrichedMember) => boolean,
): boolean {
  return people.length >= limit && people.filter(reachable).length >= Math.ceil(limit / 2);
}
