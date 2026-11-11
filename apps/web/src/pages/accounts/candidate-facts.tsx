import type { Candidate, CompanySize } from "@althius/contracts";
import { formatBrazilPhone, formatCnae, formatCnpj } from "@althius/contracts";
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

/** The yearly revenue a size allows by law: the band the registry's size stands for. */
export function useRevenueBand() {
  const { t } = useLingui();
  return (size: CompanySize) =>
    size === "mei"
      ? t`Up to R$ 81 thousand a year`
      : size === "me"
        ? t`Up to R$ 360 thousand a year`
        : size === "epp"
          ? t`R$ 360 thousand to R$ 4.8 million a year`
          : t`Over R$ 4.8 million a year`;
}

/** One fact of a company: its name, its value, and whether it takes the whole width. */
export type CandidateFact = { label: string; value: ReactNode; wide?: boolean };

/**
 * What is known of a company, from its map listing and the public registry, each fact with its name: every fact the
 * filters can ask for is here, so what was segmented can be seen on the company itself.
 */
export function useCandidateFacts(candidate: Candidate): CandidateFact[] {
  const { t, i18n } = useLingui();
  const regime = useTaxRegimeLabel();
  const sizeLabel = useSizeLabel();
  const revenueBand = useRevenueBand();
  const profile = candidate.profile ?? {};
  const facts: CandidateFact[] = [];
  const add = (label: string, value: ReactNode | undefined | null, wide = false) => {
    if (value !== undefined && value !== null && value !== "") {
      facts.push({ label, value, ...(wide ? { wide } : {}) });
    }
  };
  const yesNo = (value: boolean | undefined) =>
    value === undefined ? undefined : value ? t`Yes` : t`No`;
  add(t`CNPJ`, candidate.legalIdentifier ? formatCnpj(candidate.legalIdentifier) : undefined);
  add(
    t`Website`,
    candidate.domain ? (
      <a
        href={
          candidate.domain.startsWith("http") ? candidate.domain : `https://${candidate.domain}`
        }
        target="_blank"
        rel="noreferrer noopener"
        className="underline hover:text-foreground"
      >
        {candidate.domain}
      </a>
    ) : undefined,
  );
  add(t`Registry status`, profile.registryStatus);
  add(
    t`Head office or branch`,
    profile.branch === "matriz"
      ? t`Head office`
      : profile.branch === "filial"
        ? t`Branch`
        : undefined,
  );
  add(
    t`Opened`,
    profile.openedAt
      ? new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium", timeZone: "UTC" }).format(
          new Date(profile.openedAt),
        )
      : undefined,
  );
  add(
    t`Main CNAE`,
    profile.cnae
      ? `${formatCnae(profile.cnae.code)} ${profile.cnae.description}`.trim()
      : undefined,
    true,
  );
  add(
    t`Secondary CNAEs`,
    profile.secondaryCnaes?.length ? (
      <ul className="flex flex-col gap-0.5">
        {profile.secondaryCnaes.map((item) => (
          <li key={item.code}>
            <span className="tabular-nums text-muted-foreground">{formatCnae(item.code)}</span>{" "}
            {item.description}
          </li>
        ))}
      </ul>
    ) : undefined,
    true,
  );
  add(
    t`Size`,
    profile.size ? (
      <span className="flex flex-col">
        {sizeLabel(profile.size)}
        <span className="text-xs text-muted-foreground">{revenueBand(profile.size)}</span>
      </span>
    ) : undefined,
  );
  add(t`Simples Nacional`, yesNo(profile.simples));
  add(t`MEI`, yesNo(profile.mei));
  // Simples is already said above; another regime, when a bot gave one, is said here.
  add(
    t`Tax regime`,
    candidate.taxRegime && candidate.taxRegime !== "simples"
      ? regime(candidate.taxRegime)
      : undefined,
  );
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
  add(t`Partners`, profile.partners?.toLocaleString(i18n.locale));
  add(t`Phone`, profile.phone ? formatBrazilPhone(profile.phone) : undefined);
  return facts;
}
