import { useLinkFavicon } from "@althius/chat-ui/web";
import type { Account, AccountStage, CommitteeMember, Fit, HeatItem } from "@althius/contracts";
import { accountHeat } from "@althius/contracts";
import { Badge, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Flame } from "lucide-react";
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { IconTooltip } from "../../components/IconTooltip";
import { curve, type Point, seeded } from "../../components/scribble/primitives";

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

/** A contact's name as a link to their company's page, which opens scrolled to where that contact is. */
export function ContactLink({
  accountId,
  contactId,
  name,
  className,
}: {
  accountId: string;
  contactId: string;
  name: string;
  className?: string;
}) {
  const location = useLocation();
  return (
    <Link
      to={`/app/contas/${accountId}?contact=${contactId}`}
      state={{ from: `${location.pathname}${location.search}` }}
      className={cn("truncate hover:underline", className)}
    >
      {name}
    </Link>
  );
}

/**
 * The heat of an account as a score from 1 to 3 next to a flame, with the reasons on hover: what it has and what it
 * lacks. It never says hot or cold in words, and shows nothing while there is nothing to judge.
 */
/** The score and the words that explain it, shared by the badge on a list and the reasons on the account's page. */
function useHeatText(fit: Fit | null, hotSignals: number) {
  const { t } = useLingui();
  const heat = accountHeat({ fit, hotSignals });
  if (!heat) return null;
  // The count and what three or more is worth are one line, not the same number said twice.
  const many = heat.met.some((item) => item.reason === "many_signals");
  const has = (item: HeatItem) => {
    if (item.reason === "recent_signals") {
      const count = item.count ?? 0;
      if (many) return t`${count} signals in the last 30 days (3+ is worth 2 points)`;
      return count === 1
        ? t`1 signal in the last 30 days`
        : t`${count} signals in the last 30 days`;
    }
    return t`Fit confirmed`;
  };
  const lacks = (item: HeatItem) => {
    if (item.reason === "recent_signals") return t`no signals in the last 30 days`;
    if (item.reason === "many_signals") return t`fewer than 3 signals`;
    return t`Fit not confirmed`;
  };
  const gained = heat.met
    .filter((item) => item.reason !== "many_signals")
    .map(has)
    .join("; ");
  // Outside the profile is said once, up front: it is why the score is 1, not one more thing that is missing.
  const lost = heat.missing
    .filter((item) => !(heat.capped && item.reason === "fit"))
    .map(lacks)
    .join("; ");
  const title = t`Heat ${heat.score} of 3`;
  const reasons = [
    heat.capped ? t`Out of profile: heat capped at 1.` : "",
    gained ? t`Has: ${gained}.` : "",
    lost ? t`Missing: ${lost}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return { score: heat.score, title, reasons, explanation: `${title}. ${reasons}`.trim() };
}

/**
 * The heat of an account as a score from 1 to 3 next to a flame, with the reasons on hover or focus: what it has and
 * what it lacks. Strong heat (2 or 3) is in the accent color and weak heat (1, or outside the profile) is muted, so
 * the color agrees with the number. It never says hot or cold in words. While there is nothing to judge it shows
 * nothing, or a dash that says so when `showEmpty` is set, as a table column needs.
 */
export function HeatBadge({
  fit,
  hotSignals,
  showEmpty = false,
}: {
  fit: Fit | null;
  hotSignals: number;
  showEmpty?: boolean;
}) {
  const { t } = useLingui();
  const text = useHeatText(fit, hotSignals);
  if (!text) {
    return showEmpty ? (
      <span role="img" aria-label={t`No score yet`} className="text-muted-foreground">
        —
      </span>
    ) : null;
  }
  return (
    <IconTooltip label={text.explanation}>
      <Badge
        variant="outline"
        role="img"
        // Focusable, so the reasons open from the keyboard and not only under a mouse.
        tabIndex={0}
        aria-label={text.explanation}
        className={cn(
          "gap-1 tabular-nums",
          text.score >= 2 ? "text-primary" : "text-muted-foreground",
        )}
      >
        <Flame strokeWidth={1.8} aria-hidden="true" />
        {text.score}/3
      </Badge>
    </IconTooltip>
  );
}

/** Why the account has the heat it has, as plain text: touch has no hover, so the page says it in the open. */
export function HeatReasons({ fit, hotSignals }: { fit: Fit | null; hotSignals: number }) {
  const text = useHeatText(fit, hotSignals);
  if (!text) return null;
  return (
    <p data-testid="heat-reasons" className="text-xs text-muted-foreground">
      {text.reasons}
    </p>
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

function StackAvatar({ name, photo }: { name: string; photo?: string | null | undefined }) {
  const [failed, setFailed] = useState(false);
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      className="-ml-1.5 flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-card bg-muted text-[11px] font-medium text-muted-foreground first:ml-0"
    >
      {photo && !failed ? (
        <img
          src={photo}
          alt=""
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        initials(name)
      )}
    </span>
  );
}

/** Up to three people's pictures or initials, overlapped, and how many more there are. */
export function CommitteeStack({ names, total }: { names: CommitteeMember[]; total: number }) {
  if (total <= 0) return <span className="text-muted-foreground">—</span>;
  const shown = names.slice(0, COMMITTEE_VISIBLE);
  const rest = total - shown.length;
  return (
    <span className="flex items-center">
      {shown.map((item, index) => {
        const name = typeof item === "string" ? item : item.name;
        const photo = typeof item === "string" ? null : item.photo;
        return <StackAvatar key={`${name}-${index}`} name={name} photo={photo} />;
      })}
      {rest > 0 ? <span className="ml-1.5 text-xs text-muted-foreground">+{rest}</span> : null}
    </span>
  );
}

/** The translated name of each stage, in funnel order where a list is needed. */
export function useStageLabel(): (stage: AccountStage) => string {
  const { t } = useLingui();
  const labels: Record<AccountStage, string> = {
    discovery: t`New`,
    hot: t`Hot`,
    fit: t`Fit`,
    reaching_out: t`Reaching out`,
    replied: t`Replied`,
    meeting: t`Meeting`,
    no_show: t`NoShow`,
    in_crm: t`In CRM`,
    discarded: t`Discarded`,
  };
  return (stage) => labels[stage];
}

export type DisplayStage = AccountStage | "won";

const STAGE_COLOR: Record<DisplayStage, string> = {
  discovery: "var(--stage-discovery)",
  hot: "var(--stage-hot)",
  fit: "var(--stage-fit)",
  reaching_out: "var(--stage-reaching-out)",
  replied: "var(--stage-replied)",
  meeting: "var(--stage-meeting)",
  no_show: "var(--stage-no-show)",
  in_crm: "var(--stage-in-crm)",
  discarded: "var(--stage-discarded)",
  won: "var(--stage-won)",
};

const STAGE_SEED: Record<DisplayStage, number> = {
  discovery: 11,
  hot: 23,
  fit: 37,
  reaching_out: 53,
  replied: 71,
  meeting: 89,
  no_show: 97,
  in_crm: 103,
  discarded: 131,
  won: 151,
};

const STAGE_PATHS: Record<DisplayStage, { base: string; wash: string }> = Object.fromEntries(
  (Object.keys(STAGE_SEED) as DisplayStage[]).map((stage) => {
    const random = seeded(STAGE_SEED[stage]);
    const jitter = (amplitude: number) => random() * amplitude;
    // Chisel-tip highlighter stroke behind the word, matching a hand-drawn marker wash end-to-end.
    const band = (dy: number) =>
      curve(
        [
          [3.6 + jitter(0.8), 2.4 + dy + jitter(0.7)],
          [28, 2.0 + dy + jitter(0.8)],
          [66, 2.5 + dy + jitter(0.8)],
          [94.8 + jitter(0.8), 1.4 + dy + jitter(0.7)],
          [97.2 + jitter(0.6), 11.2 + dy + jitter(0.6)],
          [99.1 + jitter(0.6), 20.6 + dy + jitter(0.7)],
          [72, 22.0 + dy + jitter(0.8)],
          [34, 21.6 + dy + jitter(0.8)],
          [0.9 + jitter(0.7), 21.1 + dy + jitter(0.7)],
          [2.8 + jitter(0.6), 12.2 + dy + jitter(0.6)],
        ] as readonly Point[],
        true,
      );
    return [stage, { base: band(0), wash: band(0.7) }];
  }),
) as Record<DisplayStage, { base: string; wash: string }>;

/** Stage label wrapped from start to end in a hand-drawn highlighter fill using the stage's semantic color. */
export function StageMark({
  stage,
  label,
  className,
}: {
  stage: DisplayStage;
  label?: string;
  className?: string;
}) {
  const { t } = useLingui();
  const stageLabel = useStageLabel();
  const text = label ?? (stage === "won" ? t`Won` : stageLabel(stage));
  const color = STAGE_COLOR[stage];
  const paths = STAGE_PATHS[stage];
  return (
    <span
      data-stage={stage}
      className={cn(
        "relative inline-flex items-center px-1.5 py-0.5 text-[13px] leading-tight font-medium whitespace-nowrap text-foreground",
        className,
      )}
    >
      {/* Keep `size-full` so DropdownMenuItem's `[&_svg:not([class*='size-'])]:size-4` rule never shrinks the highlight box to 16px. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 100 24"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
      >
        <path d={paths.base} fill={color} opacity={0.34} />
        <path d={paths.wash} fill={color} opacity={0.14} />
      </svg>
      <span className="relative">{text}</span>
    </span>
  );
}

/** Avatar initials + owner name (or Unassigned) for table cells and sidebars. */
export function OwnerChip({
  name,
  className,
}: {
  name?: string | null | undefined;
  className?: string;
}) {
  const { t } = useLingui();
  const clean = name?.trim();
  if (!clean) {
    return (
      <span className={cn("truncate text-sm text-muted-foreground italic", className)}>
        {t`Unassigned`}
      </span>
    );
  }
  return (
    <span className={cn("flex min-w-0 items-center gap-2", className)}>
      <span
        aria-hidden="true"
        className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground"
      >
        {initials(clean)}
      </span>
      <span className="truncate text-sm text-foreground">{clean}</span>
    </span>
  );
}

/** Whether the current actor can transfer ownership of this account, matching the API rule. */
export function canTransferAccount(
  account: Pick<Account, "assignedUserId" | "createdByUserId">,
  me: { userId?: string | null; isSpaceOwner?: boolean; isAdmin?: boolean } | null | undefined,
): boolean {
  if (!me?.userId) return false;
  if (me.isSpaceOwner || me.isAdmin) return true;
  const currentOwner = account.assignedUserId || account.createdByUserId;
  return currentOwner === me.userId;
}
