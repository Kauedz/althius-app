import type { Candidate } from "@althius/contracts";
import { useLingui } from "@lingui/react/macro";

const DAY_MS = 86_400_000;

/** How long ago a signal happened, in a few words. */
export function useAgeLabel(): (iso: string | null | undefined, now?: Date) => string | null {
  const { t } = useLingui();
  return (iso, now = new Date()) => {
    if (!iso) return null;
    const at = new Date(iso).getTime();
    if (Number.isNaN(at)) return null;
    const days = Math.max(0, Math.floor((now.getTime() - at) / DAY_MS));
    if (days === 0) return t`today`;
    if (days === 1) return t`yesterday`;
    return t`${days} days ago`;
  };
}

/** The candidate's reason: the signal that brought it, as a link to the page that shows it, with its age. */
export function CandidateWhy({ candidate }: { candidate: Candidate }) {
  const age = useAgeLabel();
  const { evidence } = candidate;
  if (!evidence) return <>{candidate.reason ?? "—"}</>;
  const when = age(evidence.publishedAt);
  return (
    <span className="flex min-w-0 items-baseline gap-1.5">
      {evidence.url ? (
        <a
          href={evidence.url}
          target="_blank"
          rel="noreferrer"
          className="truncate underline underline-offset-3 hover:text-foreground"
        >
          {evidence.phrase}
        </a>
      ) : (
        <span className="truncate">{evidence.phrase}</span>
      )}
      {when ? <span className="shrink-0 text-xs text-muted-foreground">{when}</span> : null}
    </span>
  );
}

/** Newest signal first; a company with no signal is ordered by when it was found. */
export function byFreshness(a: Candidate, b: Candidate): number {
  const at = (candidate: Candidate) =>
    new Date(candidate.evidence?.publishedAt ?? candidate.createdAt).getTime();
  return at(b) - at(a);
}

export function byRankedScore(a: Candidate, b: Candidate): number {
  const aScore = a.profile?.searchScore;
  const bScore = b.profile?.searchScore;
  if (aScore !== undefined || bScore !== undefined) {
    const difference = (bScore ?? -1) - (aScore ?? -1);
    if (difference !== 0) return difference;
  }
  return byFreshness(a, b);
}
