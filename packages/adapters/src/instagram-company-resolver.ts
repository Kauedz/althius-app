import { normalizeCompanyName, normalizeDomain } from "@althius/contracts";
import { normalizeInstagramHandle } from "@althius/db";

export type InstagramProfileCandidate = {
  handle: string;
  fullName?: string | null;
  biography?: string | null;
  externalUrl?: string | null;
  isBusinessAccount?: boolean;
  businessCategory?: string | null;
};

export type WorkspaceCompanyRef = {
  id: string;
  name: string;
  domain: string | null;
};

export type WorkspaceContactRef = {
  id: string;
  accountId: string;
  name: string;
  handles: Array<{ kind: string; value: string }>;
};

export type CompanyMatchResult = {
  matchedAccountId: string;
  matchedContactId: string | null;
  confidence: "high" | "medium" | "low";
  reason: string;
};

const DOMAIN_IN_TEXT_RE =
  /\b(?:https?:\/\/)?(?:www\.)?([a-z0-9-]{2,}\.[a-z]{2,}(?:\.[a-z]{2,})?)/gi;
const GENERIC_HOSTS = new Set(["instagram.com", "linktr.ee", "wa.me", "bit.ly", "t.me"]);

function extractCompanyDomains(
  rawUrl: string | null | undefined,
  bio: string | null | undefined,
): string[] {
  const found: string[] = [];
  const pushDomain = (candidate: string | null | undefined) => {
    const dom = candidate ? normalizeDomain(candidate) : "";
    if (dom && !GENERIC_HOSTS.has(dom) && !found.includes(dom)) {
      found.push(dom);
    }
  };
  if (rawUrl) pushDomain(rawUrl);
  if (bio) {
    for (const match of bio.matchAll(DOMAIN_IN_TEXT_RE)) {
      pushDomain(match[1]);
    }
  }
  return found;
}

/**
 * Matches an Instagram interacting profile strictly against existing workspace B2B companies
 * (`TargetAccount`). Unmatched individuals stay unlinked and never materialize into PF leads.
 */
export function resolveInstagramActorToCompany(
  profile: InstagramProfileCandidate,
  accounts: readonly WorkspaceCompanyRef[],
  contacts: readonly WorkspaceContactRef[],
): CompanyMatchResult | null {
  const handle = normalizeInstagramHandle(profile.handle);
  if (!handle) return null;

  // 1. Existing verified `instagram` contact handle in workspace.
  for (const contact of contacts) {
    const hasHandle = contact.handles.some(
      (h) => h.kind === "instagram" && normalizeInstagramHandle(h.value) === handle,
    );
    if (hasHandle) {
      return {
        matchedAccountId: contact.accountId,
        matchedContactId: contact.id,
        confidence: "high",
        reason: "contact_handle",
      };
    }
  }

  // 2. Bio URL or bio domain matching an account's canonical domain.
  const domains = extractCompanyDomains(profile.externalUrl, profile.biography);
  if (domains.length > 0) {
    for (const account of accounts) {
      const accountDomain = account.domain ? normalizeDomain(account.domain) : "";
      if (accountDomain && domains.includes(accountDomain)) {
        return {
          matchedAccountId: account.id,
          matchedContactId: null,
          confidence: "high",
          reason: profile.externalUrl ? "bio_domain" : "bio_mention_domain",
        };
      }
    }
  }

  // 3. Normalized business name / handle matching an existing TargetAccount name.
  const normProfileName = profile.fullName ? normalizeCompanyName(profile.fullName) : "";
  const normHandleTokens = normalizeCompanyName(handle.replace(/[._]/g, " "));
  for (const account of accounts) {
    const normAcc = normalizeCompanyName(account.name);
    if (normAcc.length < 4) continue;
    const exactMatch =
      (normProfileName && normProfileName === normAcc) ||
      (normHandleTokens && normHandleTokens === normAcc);
    if (exactMatch) {
      return {
        matchedAccountId: account.id,
        matchedContactId: null,
        confidence: profile.isBusinessAccount ? "high" : "medium",
        reason: "business_name",
      };
    }
  }

  // 4. Known decision-maker name whose bio explicitly references their company's name.
  const fullNameLower = (profile.fullName ?? "").trim().toLowerCase();
  const bioLower = (profile.biography ?? "").trim().toLowerCase();
  if (fullNameLower.length >= 4 && bioLower) {
    for (const contact of contacts) {
      if (contact.name.trim().toLowerCase() !== fullNameLower) continue;
      const account = accounts.find((a) => a.id === contact.accountId);
      const normAcc = account ? normalizeCompanyName(account.name) : "";
      if (account && normAcc.length >= 3 && bioLower.includes(normAcc)) {
        return {
          matchedAccountId: account.id,
          matchedContactId: contact.id,
          confidence: "high",
          reason: "contact_and_company",
        };
      }
    }
  }

  return null;
}
