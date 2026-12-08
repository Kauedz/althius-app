import { useLinkFavicon } from "@althius/chat-ui/web";
import type {
  Account,
  AccountStage,
  CommitteeMember,
  Fit,
  SignalTemperature,
} from "@althius/contracts";
import { temperatureForSignalScore } from "@althius/contracts";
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

/** The words that explain a signal score: how many signals count in full and how many count less. */
function useSignalScoreText(score: number, detail?: { fresh: number; older: number }) {
  const { t } = useLingui();
  const title = t`Signal score ${score} of 100`;
  if (!detail) return { title, reasons: "", explanation: title };
  const { fresh, older } = detail;
  const parts = [
    fresh > 0
      ? fresh === 1
        ? t`1 signal in the last 15 days`
        : t`${fresh} signals in the last 15 days`
      : "",
    older > 0
      ? older === 1
        ? t`1 older signal, counting less`
        : t`${older} older signals, counting less`
      : "",
  ].filter(Boolean);
  const reasons = parts.length > 0 ? `${parts.join("; ")}.` : t`No recent signals.`;
  return { title, reasons, explanation: `${title}. ${reasons}` };
}

/** Under 25 is cold, up to 60 is warm, from 60 it is hot; the colour agrees with the number. */
function scoreTone(score: number): string {
  const temperature = temperatureForSignalScore(score);
  if (temperature === "hot") return "stroke-primary";
  if (temperature === "warm") return "stroke-brand-warm";
  return "stroke-muted-foreground";
}

/** The temperature word for a signal temperature: hot, warm or cold. */
export function useTemperatureLabel(): (temperature: SignalTemperature) => string {
  const { t } = useLingui();
  return (temperature) =>
    temperature === "hot" ? t`Hot` : temperature === "warm" ? t`Warm` : t`Cold`;
}

/**
 * The signal score of an account, from 0 to 100, as a gauge with the number in it: how much recent evidence of a
 * reason to buy the account has. The small size sits in a list or a card; the large one on the account's page, with
 * its name. The reasons open on hover or focus, and `detail` adds how many signals are fresh and how many older.
 */
export function SignalScoreGauge({
  score,
  detail,
  size = "sm",
}: {
  score: number;
  detail?: { fresh: number; older: number };
  size?: "sm" | "lg";
}) {
  const { t } = useLingui();
  const text = useSignalScoreText(score, detail);
  const large = size === "lg";
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  return (
    <IconTooltip label={text.explanation}>
      <span
        role="img"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the reasons open on focus, so a keyboard user must reach it
        tabIndex={0}
        aria-label={text.explanation}
        data-testid="signal-score"
        // Not a Badge: a Badge sizes every svg inside it to 12px, which hid the gauge.
        className={cn(
          "inline-flex flex-col items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring",
          large ? "gap-1" : "gap-0",
        )}
      >
        <svg
          viewBox="0 0 100 58"
          aria-hidden="true"
          className={large ? "h-[84px] w-[144px]" : "h-[34px] w-[58px]"}
        >
          <path
            d="M 10 52 A 40 40 0 0 1 90 52"
            fill="none"
            pathLength={100}
            strokeWidth={large ? 9 : 11}
            strokeLinecap="round"
            className="stroke-border"
          />
          {clamped > 0 ? (
            <path
              d="M 10 52 A 40 40 0 0 1 90 52"
              fill="none"
              pathLength={100}
              strokeWidth={large ? 9 : 11}
              strokeLinecap="round"
              strokeDasharray={`${clamped} 100`}
              className={scoreTone(clamped)}
            />
          ) : null}
          <text
            x="50"
            y="50"
            textAnchor="middle"
            className="fill-foreground font-light tabular-nums"
            style={{ fontSize: large ? 34 : 30 }}
          >
            {clamped}
          </text>
        </svg>
        {large ? <span className="text-xs text-muted-foreground">{t`Signal score`}</span> : null}
      </span>
    </IconTooltip>
  );
}

/** Why the account has the score it has, as plain text: touch has no hover, so the page says it in the open. */
export function SignalScoreReasons({
  score,
  detail,
}: {
  score: number;
  detail: { fresh: number; older: number };
}) {
  const text = useSignalScoreText(score, detail);
  return (
    <p data-testid="signal-score-reasons" className="text-xs text-muted-foreground">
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
      className="-ml-1.5 flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-card bg-muted text-xs font-medium text-muted-foreground first:ml-0"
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
        className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground"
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
