import { useLingui } from "@lingui/react/macro";
import { useLinkFavicon } from "@rakazo/chat-ui/web";
import type { AccountStage, Fit } from "@rakazo/contracts";
import { Badge, cn } from "@rakazo/ui-web";
import { Flame } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

const COMMITTEE_VISIBLE = 3;

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * The company's logo, the icon of its own site, or its initials in a circle while there is none. The API
 * fetches and caches the icon, so the browser never contacts the site. Decorative: the name is always beside it.
 */
export function CompanyMark({
  name,
  domain,
  className,
}: {
  name: string;
  domain?: string | null | undefined;
  className?: string;
}) {
  const favicon = useLinkFavicon(domain ? `https://${domain}` : "");
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-xs font-medium text-muted-foreground",
        className,
      )}
    >
      {favicon.icon ? (
        <img
          src={favicon.icon}
          alt=""
          loading="lazy"
          decoding="async"
          onError={favicon.unusable}
          className="size-full bg-favicon-plate object-contain p-1"
        />
      ) : (
        initials(name)
      )}
    </span>
  );
}

/** The company name as a link to its page, remembering the list address to come back to. */
export function AccountLink({
  id,
  name,
  title,
  className,
}: {
  id: string;
  name: string;
  title?: string | undefined;
  className?: string;
}) {
  const location = useLocation();
  return (
    <Link
      to={`/app/contas/${id}`}
      state={{ from: `${location.pathname}${location.search}` }}
      title={title}
      className={cn("truncate font-medium hover:underline", className)}
    >
      {name}
    </Link>
  );
}

/** A flame and the number of signals under 30 days old; nothing when there are none. */
export function SignalBadge({ count }: { count: number }) {
  const { t } = useLingui();
  if (count <= 0) return null;
  return (
    <Badge
      variant="outline"
      role="img"
      aria-label={count === 1 ? t`Hot, 1 signal` : t`Hot, ${count} signals`}
      className="gap-1 text-primary tabular-nums"
    >
      <Flame strokeWidth={1.8} aria-hidden="true" />
      {count}
    </Badge>
  );
}

export function FitLabel({ fit }: { fit: Fit | null }) {
  const { t } = useLingui();
  if (fit === "fit") return <span>{t`Fit`}</span>;
  if (fit === "not_fit") return <span className="text-muted-foreground">{t`Not a fit`}</span>;
  return (
    <span role="img" aria-label={t`Fit not evaluated`} className="text-muted-foreground">
      —
    </span>
  );
}

/** Up to three people's initials, overlapped, and how many more there are. */
export function CommitteeStack({ names, total }: { names: string[]; total: number }) {
  if (total <= 0) return <span className="text-muted-foreground">—</span>;
  const shown = names.slice(0, COMMITTEE_VISIBLE);
  const rest = total - shown.length;
  return (
    <span className="flex items-center">
      {shown.map((name) => (
        <span
          key={name}
          role="img"
          aria-label={name}
          title={name}
          className="-ml-1.5 flex size-6 items-center justify-center rounded-full border-2 border-card bg-muted text-[10px] font-medium text-muted-foreground first:ml-0"
        >
          {initials(name)}
        </span>
      ))}
      {rest > 0 ? <span className="ml-1.5 text-xs text-muted-foreground">+{rest}</span> : null}
    </span>
  );
}

/** The translated name of each stage, in funnel order where a list is needed. */
export function useStageLabel(): (stage: AccountStage) => string {
  const { t } = useLingui();
  const labels: Record<AccountStage, string> = {
    discovery: t`Discovery`,
    hot: t`Hot`,
    fit: t`Fit`,
    reaching_out: t`Reaching out`,
    replied: t`Replied`,
    meeting: t`Meeting`,
    in_crm: t`In CRM`,
    discarded: t`Discarded`,
  };
  return (stage) => labels[stage];
}
