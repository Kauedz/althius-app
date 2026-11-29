import type { Candidate, Round } from "@althius/contracts";
import { discoveryCredits, formatCnpj, ROUND_MAX_RESULTS } from "@althius/contracts";
import { Badge, Button, cn, Skeleton } from "@althius/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@althius/ui-web/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@althius/ui-web/components/ui/tooltip";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Ban, Loader2, UserPlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { OverLimitDialog } from "../../components/OverLimitDialog";
import {
  overLimitMessage,
  useDiscovery,
  useLgpd,
  useRounds,
} from "../../lib/discovery/use-discovery";
import { useSpaceQueries } from "../../lib/query";
import { AccountLink, CompanyMark } from "../accounts/account-parts";
import { CandidateWhy } from "../accounts/candidate-evidence";
import { useSizeLabel } from "../accounts/candidate-facts";
import type { CandidateActions } from "../accounts/company-panel";
import { SiteLink } from "../accounts/company-panel";
import { LgpdDialog } from "../accounts/lgpd-dialog";
import { useRoundLabels } from "../accounts/saved-searches";
import { FIRST_CELL, FIRST_HEAD, HEAD } from "../accounts/table-style";

const TERM_REQUIRED = "LGPD_ACCEPTANCE_REQUIRED";

/**
 * The row's decisions in the width of a chat: sending is the main one and keeps its label; dismissing and excluding are
 * icon buttons that name themselves in a tooltip and to screen readers.
 */
function RowActions({ busy, failed, onSend, onDismiss, onExclude }: CandidateActions) {
  const { t } = useLingui();
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1 whitespace-nowrap">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="sm"
                disabled={busy}
                onClick={onSend}
                aria-label={t`Send to Accounts`}
                className="px-2 @[520px]/card:px-3"
              />
            }
          >
            <UserPlus aria-hidden="true" className="size-3.5 @[520px]/card:mr-1.5" />
            <span className="hidden @[520px]/card:inline">
              <Trans>Send to Accounts</Trans>
            </span>
          </TooltipTrigger>
          <TooltipContent className="@[520px]/card:hidden">{t`Send to Accounts`}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={<Button size="icon-sm" variant="outline" />}
            disabled={busy}
            onClick={onDismiss}
          >
            <X aria-hidden="true" className="size-3.5" />
            <span className="sr-only">{t`Dismiss`}</span>
          </TooltipTrigger>
          <TooltipContent>{t`Dismiss`}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={<Button size="icon-sm" variant="ghost" />}
            disabled={busy}
            onClick={onExclude}
          >
            <Ban aria-hidden="true" className="size-3.5" />
            <span className="sr-only">{t`Exclude`}</span>
          </TooltipTrigger>
          <TooltipContent>{t`Exclude`}</TooltipContent>
        </Tooltip>
      </div>
      {failed ? (
        <span role="alert" className="text-[13px] text-destructive">
          <Trans>Couldn't do that. Try again.</Trans>
        </span>
      ) : null}
    </div>
  );
}

/** How often the companies are read again while a search is still finding them. */
const LIVE_POLL_MS = 4_000;

/**
 * A short run in one line: how many of the number asked came, and the one next step, which runs the search again at the
 * cost shown. Where the companies were lost stays behind "See details".
 */
function ShortRun({ round, shown }: { round: Round; shown: number }) {
  const { t } = useLingui();
  const labels = useRoundLabels();
  const rounds = useRounds();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const [overLimit, setOverLimit] = useState<string | null>(null);
  const headline = labels.short(round, shown);
  if (!headline) return null;
  const next = labels.nextStep(round, shown);
  const widened = round.lastRunStats?.widenedTo;
  const details = [labels.status(round)?.text, widened ? t`Also looked in ${widened}.` : undefined]
    .filter(Boolean)
    .join(" · ");
  const cost = discoveryCredits({
    requested: round.maxResults,
    criteria: round.criteria,
  }).estimate;

  async function widen(confirmOverLimit = false) {
    if (!next || state === "busy") return;
    setState("busy");
    try {
      if (!confirmOverLimit) await rounds.update({ id: round.id, criteria: next.criteria });
      await rounds.run(round.id, cost, confirmOverLimit);
      setState("idle");
    } catch (error) {
      const message = overLimitMessage(error);
      if (message !== null) {
        setOverLimit(message);
        setState("idle");
      } else {
        setState("failed");
      }
    }
  }

  return (
    <div className="flex flex-col gap-1 px-1" data-testid="discovery-short-run">
      <OverLimitDialog
        message={overLimit}
        onCancel={() => setOverLimit(null)}
        onConfirm={() => {
          setOverLimit(null);
          void widen(true);
        }}
      />
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[13px] font-medium text-foreground">{headline}.</span>
        {next ? (
          <Button
            size="sm"
            variant="outline"
            disabled={state === "busy"}
            onClick={() => void widen()}
          >
            {state === "busy" ? (
              <Loader2
                aria-hidden="true"
                className="mr-1.5 size-3.5 animate-spin motion-reduce:animate-none"
              />
            ) : null}
            {next.label}
          </Button>
        ) : null}
        {next && details ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            className="rounded-sm text-[12px] text-muted-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {open ? t`Hide details` : t`See details`}
          </button>
        ) : null}
      </div>
      {next ? (
        <span className="text-[12px] text-muted-foreground">
          {t`Reserves ${cost} credits; only the new companies found are charged.`}
        </span>
      ) : null}
      {details && (open || !next) ? (
        <p className="text-[12px] text-muted-foreground">{details}</p>
      ) : null}
      {state === "failed" ? (
        <span role="alert" className="text-[13px] text-destructive">
          <Trans>Couldn't start the search. Try again.</Trans>
        </span>
      ) : null}
    </div>
  );
}

export function DiscoveryResultsCard({ roundId, since }: { roundId: string; since: string }) {
  const { t } = useLingui();
  const rounds = useRounds();
  const round = rounds.rounds.find((r) => r.id === roundId);
  const discovery = useDiscovery();
  const lgpd = useLgpd("discovery_send");
  const roundLabels = useRoundLabels();
  const sizeLabel = useSizeLabel();

  const queries = useSpaceQueries();
  const waiting = Boolean(round?.runRequested);
  // While the search runs, its companies are read again, so each shows as soon as it is confirmed.
  const candidatesQuery = useQuery({
    ...queries.discovery.list.queryOptions({ input: {} }),
    refetchInterval: waiting ? LIVE_POLL_MS : false,
  });

  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && !waiting) void discovery.reload();
    wasWaiting.current = waiting;
  }, [waiting, discovery.reload]);

  const [asking, setAsking] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());

  async function act(ids: string[], action: (id: string) => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setFailed(new Set());
    const bad = new Set<string>();
    for (const id of ids) {
      try {
        await action(id);
      } catch (error) {
        if ((error as { message?: string }).message === TERM_REQUIRED) {
          setAsking(ids.slice(ids.indexOf(id)));
          break;
        }
        bad.add(id);
      }
    }
    setFailed(bad);
    setBusy(false);
  }

  const send = (ids: string[]) =>
    act(ids, async (id) => {
      await discovery.send(id);
    });

  function ask(ids: string[]) {
    if (lgpd.remembered) void send(ids);
    else setAsking(ids);
  }

  const actionsOf = (candidate: Candidate): CandidateActions => ({
    busy,
    failed: failed.has(candidate.id),
    onSend: () => ask([candidate.id]),
    onDismiss: () => void act([candidate.id], (id) => discovery.dismiss(id)),
    onExclude: () => void act([candidate.id], (id) => discovery.exclude(id)),
  });

  if (rounds.loading || candidatesQuery.isLoading) {
    return (
      <div className="flex w-full flex-col gap-2" data-testid="discovery-results">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }

  if (!round) {
    return (
      <p className="text-[13px] text-muted-foreground" data-testid="discovery-results">
        <Trans>This search was removed.</Trans>
      </p>
    );
  }

  // What the search is doing while it runs: where it looks, or that it checks the registry.
  const progress = round.runRequested ? (
    <div
      role="status"
      className="flex items-center gap-2 px-1 text-[13px] text-muted-foreground"
      data-testid="discovery-progress"
    >
      <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
      <span>
        {round.running ? roundLabels.status(round)?.text : <Trans>Searching for companies…</Trans>}
      </span>
    </div>
  ) : null;

  if (candidatesQuery.isError) {
    return (
      <p role="alert" className="text-[13px] text-destructive" data-testid="discovery-results">
        {t`Couldn't load the companies`}
      </p>
    );
  }

  const allCandidates = candidatesQuery.data ?? [];
  const roundCandidates = allCandidates
    .filter((c) => {
      if (c.roundId != null) {
        return c.roundId === roundId;
      }
      return c.source === "round" && round && c.reason === round.name && c.createdAt >= since;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, ROUND_MAX_RESULTS);

  if (roundCandidates.length === 0 && progress) {
    return <div data-testid="discovery-results">{progress}</div>;
  }

  if (roundCandidates.length === 0 && roundLabels.short(round)) {
    return (
      <div data-testid="discovery-results">
        <ShortRun round={round} shown={0} />
      </div>
    );
  }

  if (roundCandidates.length === 0) {
    const roundStatus = roundLabels.status(round);
    if (roundStatus) {
      return (
        <p
          className={cn(
            "text-[13px]",
            roundStatus.problem ? "text-destructive" : "text-muted-foreground",
          )}
          data-testid="discovery-results"
        >
          {roundStatus.text}
        </p>
      );
    }
    return (
      <p className="text-[13px] text-muted-foreground" data-testid="discovery-results">
        <Trans>No companies found.</Trans>
      </p>
    );
  }

  const verifiedCandidates = roundCandidates.filter(
    (c) => !c.profile?.match || c.profile.match.tier === "high",
  );
  const unconfirmedCandidates = roundCandidates.filter(
    (c) => Boolean(c.profile?.match) && c.profile?.match?.tier !== "high",
  );

  function renderMatchBadge(candidate: Candidate) {
    const match = candidate.profile?.match;
    if (!match) return null;
    if (match.tier === "high") {
      return (
        <Badge variant="secondary" className="text-xs font-normal">
          {t`Verified`}
        </Badge>
      );
    }
    if (match.note === "marca/produto") {
      return (
        <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
          {t`Brand/product`}
        </Badge>
      );
    }
    if (match.tier === "medium") {
      return (
        <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
          {t`Probable`}
        </Badge>
      );
    }
    return null;
  }

  function renderStatus(candidate: Candidate) {
    switch (candidate.status) {
      case "new":
        return t`To review`;
      case "dismissed":
        return t`Dismissed`;
      case "excluded":
        return t`Excluded`;
      case "sent":
        return candidate.accountId ? (
          <AccountLink id={candidate.accountId} name={t`In Accounts`} />
        ) : (
          t`In Accounts`
        );
      default:
        return null;
    }
  }

  return (
    <div className="@container/card flex w-full flex-col gap-2" data-testid="discovery-results">
      {progress ?? <ShortRun round={round} shown={roundCandidates.length} />}
      {/* The sticky header and first column take the card's background, so no seam shows inside it. */}
      <div className="max-w-full overflow-x-auto rounded-xl border border-border bg-card">
        <Table className="w-full table-fixed min-w-[28rem]">
          <TableHeader>
            <TableRow>
              <TableHead
                className={cn(FIRST_HEAD, "w-[28%] bg-card truncate")}
              >{t`Company`}</TableHead>
              <TableHead className={cn(HEAD, "w-[18%] bg-card truncate")}>{t`Location`}</TableHead>
              <TableHead className={cn(HEAD, "w-[22%] bg-card truncate")}>{t`Why`}</TableHead>
              <TableHead className={cn(HEAD, "w-[12%] bg-card truncate")}>{t`Status`}</TableHead>
              <TableHead
                className={cn(
                  HEAD,
                  "sticky right-0 z-2 w-[20%] min-w-[6.5rem] bg-card pr-3 text-right",
                )}
              >
                <span className="sr-only">
                  <Trans>Actions</Trans>
                </span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {verifiedCandidates.map((candidate) => {
              const place =
                [candidate.location?.city, candidate.location?.state].filter(Boolean).join(" – ") ||
                "—";
              return (
                <TableRow
                  key={candidate.id}
                  data-testid={`discovery-result-${candidate.id}`}
                  className="group/row"
                >
                  <TableCell className={cn(FIRST_CELL, "w-[28%] bg-card truncate")}>
                    <div className="flex min-w-0 items-center gap-2">
                      <CompanyMark name={candidate.name} domain={candidate.domain} />
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate font-medium" title={candidate.name}>
                          {candidate.name}
                        </span>
                        {candidate.domain ? (
                          <SiteLink
                            domain={candidate.domain}
                            className="truncate text-xs text-muted-foreground"
                          />
                        ) : null}
                        {candidate.legalIdentifier ? (
                          <span className="truncate text-xs tabular-nums text-muted-foreground">
                            {formatCnpj(candidate.legalIdentifier)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell
                    className="w-[18%] truncate text-xs text-muted-foreground"
                    title={place !== "—" ? place : undefined}
                  >
                    {place}
                  </TableCell>
                  <TableCell
                    className="w-[22%] max-w-[13rem] truncate"
                    title={candidate.evidence?.phrase ?? candidate.reason ?? undefined}
                  >
                    <div className="flex flex-col gap-0.5 truncate">
                      <CandidateWhy candidate={candidate} />
                      {candidate.profile?.size ? (
                        <span
                          className="truncate text-[12px] text-muted-foreground"
                          title={sizeLabel(candidate.profile.size)}
                        >
                          {sizeLabel(candidate.profile.size)}
                        </span>
                      ) : candidate.profile?.sizeUnconfirmed ? (
                        <span
                          className="truncate text-[12px] text-muted-foreground"
                          title={t`Size not confirmed`}
                        >
                          {t`Size not confirmed`}
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="w-[12%] truncate text-xs text-muted-foreground">
                    <div className="flex flex-col items-start gap-1">
                      {renderMatchBadge(candidate)}
                      <span>{renderStatus(candidate)}</span>
                    </div>
                  </TableCell>
                  <TableCell className="sticky right-0 z-1 w-[20%] min-w-[6.5rem] bg-card pr-3 text-right">
                    {candidate.status === "new" ? <RowActions {...actionsOf(candidate)} /> : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {unconfirmedCandidates.length > 0 ? (
        <details
          className="rounded-xl border border-border bg-card px-3 py-2"
          data-testid="discovery-unconfirmed"
        >
          <summary className="cursor-pointer select-none text-[13px] font-medium text-muted-foreground">
            {t`Unconfirmed (${unconfirmedCandidates.length})`}
          </summary>
          <div className="mt-2 flex flex-col divide-y divide-border">
            {unconfirmedCandidates.map((candidate) => (
              <div
                key={candidate.id}
                data-testid={`discovery-result-${candidate.id}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <CompanyMark name={candidate.name} domain={candidate.domain} />
                  <div className="flex min-w-0 flex-col">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-medium">{candidate.name}</span>
                      {renderMatchBadge(candidate)}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {candidate.domain ? <SiteLink domain={candidate.domain} /> : null}
                      {candidate.legalIdentifier ? (
                        <span className="tabular-nums">
                          {formatCnpj(candidate.legalIdentifier)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
                {candidate.status === "new" ? <RowActions {...actionsOf(candidate)} /> : null}
              </div>
            ))}
          </div>
        </details>
      ) : null}
      <div className="flex justify-end px-1">
        <Link
          to="/app/contas?tab=discovery"
          className="text-[13px] text-muted-foreground hover:underline"
        >
          <Trans>Open in Discovery</Trans>
        </Link>
      </div>
      <LgpdDialog
        open={asking !== null}
        onCancel={() => setAsking(null)}
        onAgree={async (remember) => {
          const ids = asking;
          if (!ids) return;
          await lgpd.accept(remember);
          setAsking(null);
          await send(ids);
        }}
      />
    </div>
  );
}
