import type { Candidate, CompanySize } from "@althius/contracts";
import { useLingui } from "@lingui/react/macro";
import { Star } from "lucide-react";
import type { ReactNode } from "react";
import { useTaxRegimeLabel } from "../../lib/discovery/tax-regime";

export function useSizeLabel() {
  const { t } = useLingui();
  return (size: CompanySize) =>
    size === "mei"
      ? t`MEI`
      : size === "me"
        ? t`Micro (ME)`
        : size === "epp"
          ? t`Small (EPP)`
          : t`Other sizes`;
}

/** The map rating, with the number of reviews behind it. */
export function Rating({ candidate }: { candidate: Candidate }) {
  const rating = candidate.profile?.rating;
  if (rating === undefined) return null;
  const reviews = candidate.profile?.reviews;
  return (
    <span className="inline-flex items-center gap-1 tabular-nums">
      <Star aria-hidden="true" className="size-3 fill-current text-warning" />
      {rating.toFixed(1)}
      {reviews !== undefined ? <span className="text-muted-foreground">({reviews})</span> : null}
    </span>
  );
}

/** The street address in one line, or nothing when the company has none. */
export function addressOf(candidate: Candidate): string {
  const location = candidate.location;
  return [
    [location?.street, location?.number].filter(Boolean).join(", "),
    location?.district,
    [location?.city, location?.state].filter(Boolean).join(" - "),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What is known of a company, from its map listing and the public registry, each fact with its name. */
export function useCandidateFacts(candidate: Candidate): { label: string; value: ReactNode }[] {
  const { t, i18n } = useLingui();
  const regime = useTaxRegimeLabel();
  const sizeLabel = useSizeLabel();
  const profile = candidate.profile ?? {};
  const facts: { label: string; value: ReactNode }[] = [];
  const add = (label: string, value: ReactNode | undefined | null) => {
    if (value !== undefined && value !== null && value !== "") facts.push({ label, value });
  };
  add(t`Phone`, profile.phone);
  add(t`CNAE`, profile.cnae ? `${profile.cnae.code} · ${profile.cnae.description}` : undefined);
  add(t`Size`, profile.size ? sizeLabel(profile.size) : undefined);
  add(t`Tax regime`, candidate.taxRegime ? regime(candidate.taxRegime) : undefined);
  add(t`Employees`, candidate.employees?.toLocaleString(i18n.locale));
  add(
    t`Share capital`,
    profile.capital !== undefined
      ? new Intl.NumberFormat(i18n.locale, {
          style: "currency",
          currency: "BRL",
          maximumFractionDigits: 0,
        }).format(profile.capital)
      : undefined,
  );
  add(
    t`Opened`,
    profile.openedAt
      ? new Intl.DateTimeFormat(i18n.locale, { year: "numeric", month: "short" }).format(
          new Date(profile.openedAt),
        )
      : undefined,
  );
  add(t`Partners`, profile.partners?.toLocaleString(i18n.locale));
  add(t`Registry status`, profile.registryStatus);
  return facts;
}
