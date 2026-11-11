import type { Candidate } from "@althius/contracts";
import { formatCnpj, ROUND_MAX_RESULTS } from "@althius/contracts";
import { Button, cn, Skeleton } from "@althius/ui-web";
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
import { useDiscovery, useLgpd, useRounds } from "../../lib/discovery/use-discovery";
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

export function DiscoveryResultsCard({ roundId, since }: { roundId: string; since: string }) {
  const { t } = useLingui();
  const rounds = useRounds();
  const round = rounds.rounds.find((r) => r.id === roundId);
  const discovery = useDiscovery();
  const lgpd = useLgpd("discovery_send");
  const roundLabels = useRoundLabels();
  const sizeLabel = useSizeLabel();

  const queries = useSpaceQueries();
  const candidatesQuery = useQuery(queries.discovery.list.queryOptions({ input: {} }));

  const waiting = Boolean(round?.runRequested);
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

  if (round.runRequested) {
    return (
      <div
        className="flex items-center gap-2 text-[13px] text-muted-foreground"
        data-testid="discovery-results"
      >
        <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
        <span>
          <Trans>Searching for companies…</Trans>
        </span>
      </div>
    );
  }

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
            {roundCandidates.map((candidate) => {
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
                          <span className="truncate text-[11px] tabular-nums text-muted-foreground">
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
                    {renderStatus(candidate)}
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
