import type { Candidate, Exclusion } from "@althius/contracts";
import { BRAZIL_STATES } from "@althius/contracts";
import { Button, Checkbox, cn } from "@althius/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@althius/ui-web/components/ui/table";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowLeft, ExternalLink, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTaxRegimeLabel } from "../../lib/discovery/tax-regime";
import {
  useDiscovery,
  useLgpd,
  useRounds,
  useSearchRunner,
} from "../../lib/discovery/use-discovery";
import type { BrazilStateCode } from "../../lib/maps/brazil-states";
import { CompanyMark } from "./account-parts";
import { byFreshness, CandidateWhy } from "./candidate-evidence";
import { DiscoveryMap, stateOfCandidate } from "./discovery-map";
import { LgpdDialog } from "./lgpd-dialog";
import { RoundsPanel } from "./rounds-panel";

const TERM_REQUIRED = "LGPD_ACCEPTANCE_REQUIRED";

// The header stays put on vertical scroll and the company column on horizontal scroll, as in Accounts.
const HEAD = "sticky top-0 z-2 bg-background text-xs font-normal text-muted-foreground";
const FIRST_HEAD = cn(HEAD, "left-0 z-3");
const FIRST_CELL = "sticky left-0 z-1 bg-background";

function placeOf(candidate: Candidate): string | null {
  const { city, state } = candidate.location ?? {};
  return [city, state].filter(Boolean).join(" - ") || null;
}

/** The site as a link that opens in a new tab; the address a person sees is the bare domain. */
function SiteLink({ domain, className }: { domain: string; className?: string }) {
  return (
    <a
      href={`https://${domain}`}
      target="_blank"
      rel="noopener noreferrer"
      className={cn("inline-flex items-center gap-1 hover:underline", className)}
    >
      <span className="truncate">{domain}</span>
      <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
    </a>
  );
}

const dash = <span className="text-muted-foreground">—</span>;

type Row = { candidate: Candidate; busy: boolean; failed: boolean };

function CandidateRow({
  candidate,
  busy,
  failed,
  checked,
  onCheck,
  onOpen,
  onSend,
  onDismiss,
  onExclude,
}: Row & {
  checked: boolean;
  onCheck: (on: boolean) => void;
  onOpen: () => void;
  onSend: () => void;
  onDismiss: () => void;
  onExclude: () => void;
}) {
  const { t } = useLingui();
  const regime = useTaxRegimeLabel();
  const place = placeOf(candidate);
  return (
    <TableRow className="h-12">
      <TableCell className={FIRST_CELL}>
        <span className="flex min-w-0 items-center gap-2.5">
          <Checkbox
            aria-label={t`Select ${candidate.name}`}
            checked={checked}
            onCheckedChange={onCheck}
          />
          <CompanyMark name={candidate.name} domain={candidate.domain} />
          <span className="flex min-w-0 max-w-64 flex-col">
            <button
              type="button"
              onClick={onOpen}
              className="truncate text-left font-medium hover:underline"
            >
              {candidate.name}
            </button>
            {candidate.domain ? (
              <SiteLink domain={candidate.domain} className="text-xs text-muted-foreground" />
            ) : null}
          </span>
        </span>
      </TableCell>
      <TableCell className="text-muted-foreground">{candidate.segment ?? dash}</TableCell>
      <TableCell>
        {place ?? (
          <span className="text-muted-foreground">
            <Trans>No address</Trans>
          </span>
        )}
      </TableCell>
      <TableCell className="text-muted-foreground tabular-nums">
        {candidate.employees?.toLocaleString() ?? dash}
      </TableCell>
      <TableCell className="text-muted-foreground">
        {candidate.taxRegime ? regime(candidate.taxRegime) : dash}
      </TableCell>
      <TableCell className="max-w-72 truncate text-muted-foreground">
        <CandidateWhy candidate={candidate} />
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1">
          {failed ? (
            <span role="alert" className="mr-2 text-[13px] text-destructive">
              <Trans>Couldn't do that. Try again.</Trans>
            </span>
          ) : null}
          <Button size="sm" disabled={busy} onClick={onSend}>
            <Trans>Send to Accounts</Trans>
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onDismiss}>
            <Trans>Dismiss</Trans>
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onExclude}>
            <Trans>Exclude</Trans>
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

/** The page of one company that is still to be decided: what is known about it, and what to do with it. */
function CandidateDetail({
  candidate,
  busy,
  failed,
  onBack,
  onSend,
  onDismiss,
  onExclude,
}: Row & {
  onBack: () => void;
  onSend: () => void;
  onDismiss: () => void;
  onExclude: () => void;
}) {
  const { t } = useLingui();
  const regime = useTaxRegimeLabel();
  const location = candidate.location;
  const address = [
    [location?.street, location?.number].filter(Boolean).join(", "),
    location?.district,
    [location?.city, location?.state].filter(Boolean).join(" - "),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section className="flex flex-col gap-5 rounded-xl border border-border p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-4">
          <CompanyMark
            name={candidate.name}
            domain={candidate.domain}
            className="size-14 text-lg"
          />
          <div className="flex min-w-0 flex-col">
            <h2 className="truncate text-lg font-medium">{candidate.name}</h2>
            {candidate.domain ? (
              <SiteLink domain={candidate.domain} className="text-sm text-muted-foreground" />
            ) : null}
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          <Trans>Back</Trans>
        </Button>
      </div>
      {candidate.description ? (
        <p className="max-w-prose text-sm text-muted-foreground">{candidate.description}</p>
      ) : null}
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Fact label={t`Segment`}>{candidate.segment ?? dash}</Fact>
        <Fact label={t`Location`}>{address || dash}</Fact>
        <Fact label={t`Employees`}>{candidate.employees?.toLocaleString() ?? dash}</Fact>
        <Fact label={t`Tax regime`}>
          {candidate.taxRegime ? regime(candidate.taxRegime) : dash}
        </Fact>
        <Fact label={t`Why`}>
          <CandidateWhy candidate={candidate} />
        </Fact>
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy} onClick={onSend}>
          <Trans>Send to Accounts</Trans>
        </Button>
        <Button variant="outline" disabled={busy} onClick={onDismiss}>
          <Trans>Dismiss</Trans>
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onExclude}>
          <Trans>Exclude</Trans>
        </Button>
        {failed ? (
          <span role="alert" className="text-[13px] text-destructive">
            <Trans>Couldn't do that. Try again.</Trans>
          </span>
        ) : null}
      </div>
    </section>
  );
}

function ExcludedList({
  exclusions,
  onRestore,
}: {
  exclusions: Exclusion[];
  onRestore: (id: string) => Promise<void>;
}) {
  const { t } = useLingui();
  if (exclusions.length === 0) return null;
  return (
    <details className="rounded-xl border border-border px-4 py-2">
      <summary className="cursor-pointer text-sm">{t`Excluded · ${exclusions.length}`}</summary>
      <ul className="mt-1 divide-y divide-border">
        {exclusions.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
            <span className="min-w-0 truncate">
              {item.name}
              <span className="ml-2 text-xs text-muted-foreground">
                {item.domain ?? item.cnpjRoot}
              </span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => void onRestore(item.id)}>
              <Trans>Allow again</Trans>
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * The companies bots and people proposed, with the map first and the list below it in the layout of Accounts. Each
 * one can be opened, and several can be ticked to send or dismiss together. Sending to Accounts needs the term;
 * excluding drops the company and its branches for good. Company data only; no person appears here.
 */
export function DiscoveryTab({
  onOpenAccount,
  onOpenBot,
  initialSignal,
}: {
  onOpenAccount: (accountId: string) => void;
  /** Goes to the chat with the bot a search was handed to. */
  onOpenBot: (botId: string) => void;
  initialSignal?: string | undefined;
}) {
  const { t } = useLingui();
  const discovery = useDiscovery();
  const lgpd = useLgpd("discovery_send");
  const rounds = useRounds();
  const runner = useSearchRunner();
  // When a search that was waiting for the worker finishes, the companies it found are read in.
  const waiting = rounds.rounds.some((round) => round.runRequested);
  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && !waiting) void discovery.reload();
    wasWaiting.current = waiting;
  }, [waiting, discovery.reload]);
  // The ids waiting for the term to be agreed to; sending goes on with them once it is.
  const [asking, setAsking] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [stateFilter, setStateFilter] = useState<BrazilStateCode | undefined>(undefined);
  const shown = (
    stateFilter
      ? discovery.candidates.filter((candidate) => stateOfCandidate(candidate) === stateFilter)
      : discovery.candidates
  )
    .slice()
    .sort(byFreshness);
  const opened = discovery.candidates.find((candidate) => candidate.id === openId);
  const stateName = BRAZIL_STATES.find((state) => state.code === stateFilter)?.name;

  /** Runs the action on each id, one after the other; the ones that fail are marked so they can be tried again. */
  async function act(ids: string[], action: (id: string) => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setFailed(new Set());
    const bad = new Set<string>();
    for (const id of ids) {
      try {
        await action(id);
      } catch (error) {
        // The term changed or was never agreed to: the server says so, and the person is asked.
        if ((error as { message?: string }).message === TERM_REQUIRED) {
          setAsking(ids.slice(ids.indexOf(id)));
          break;
        }
        bad.add(id);
      }
    }
    setFailed(bad);
    setPicked((current) => new Set([...current].filter((id) => bad.has(id))));
    setBusy(false);
    if (openId && ids.includes(openId) && !bad.has(openId)) setOpenId(null);
  }

  const send = (ids: string[]) =>
    act(ids, async (id) => {
      const accountId = await discovery.send(id);
      // One company sent on its own opens the account it became; several stay on the list.
      if (ids.length === 1) onOpenAccount(accountId);
    });

  function ask(ids: string[]) {
    if (lgpd.remembered) void send(ids);
    else setAsking(ids);
  }

  if (discovery.error) {
    return (
      <p className="text-sm text-muted-foreground">
        <Trans>Couldn't load the companies</Trans>
      </p>
    );
  }

  const rowActions = (candidate: Candidate) => ({
    busy,
    failed: failed.has(candidate.id),
    onSend: () => ask([candidate.id]),
    onDismiss: () => void act([candidate.id], (id) => discovery.dismiss(id)),
    onExclude: () => void act([candidate.id], (id) => discovery.exclude(id)),
  });
  const everyone = shown.length > 0 && shown.every((candidate) => picked.has(candidate.id));
  const chosen = [...picked];

  return (
    <div className="flex min-h-0 flex-col gap-6 pb-10">
      <RoundsPanel
        data={rounds}
        bots={runner.bots}
        onAsk={async (botId, name) => {
          await runner.ask(botId, name);
          onOpenBot(botId);
        }}
        initialSignal={initialSignal}
      />
      {discovery.candidates.length > 0 ? (
        <DiscoveryMap
          candidates={discovery.candidates}
          selected={stateFilter}
          onSelect={setStateFilter}
          onOpen={setOpenId}
          onLocate={discovery.locate}
        />
      ) : null}
      {!discovery.loading && discovery.candidates.length === 0 ? (
        <p className="font-hand text-lg text-muted-foreground">
          <Trans>No companies to review</Trans>
        </p>
      ) : opened ? (
        <CandidateDetail
          candidate={opened}
          {...rowActions(opened)}
          onBack={() => setOpenId(null)}
        />
      ) : (
        <>
          {stateFilter || chosen.length > 0 ? (
            <div className="flex flex-wrap items-center gap-3">
              {stateFilter ? (
                <Button size="sm" variant="outline" onClick={() => setStateFilter(undefined)}>
                  {stateName ?? stateFilter}
                  <X aria-hidden="true" />
                  <span className="sr-only">
                    <Trans>Clear filter</Trans>
                  </span>
                </Button>
              ) : null}
              {chosen.length > 0 ? (
                <>
                  <span className="text-[13px] text-muted-foreground">
                    {t`${chosen.length} selected`}
                  </span>
                  <Button size="sm" disabled={busy} onClick={() => ask(chosen)}>
                    <Trans>Send to Accounts</Trans>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void act(chosen, (id) => discovery.dismiss(id))}
                  >
                    <Trans>Dismiss</Trans>
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
                    <Trans>Clear</Trans>
                  </Button>
                </>
              ) : null}
            </div>
          ) : null}
          <div className="min-h-0 overflow-auto">
            <Table className="min-w-[60rem]">
              <TableHeader>
                <TableRow>
                  <TableHead className={FIRST_HEAD}>
                    <span className="flex items-center gap-2.5">
                      <Checkbox
                        aria-label={t`Select all`}
                        checked={everyone}
                        onCheckedChange={(on) =>
                          setPicked(
                            on ? new Set(shown.map((candidate) => candidate.id)) : new Set(),
                          )
                        }
                      />
                      <Trans>Company</Trans>
                    </span>
                  </TableHead>
                  <TableHead className={HEAD}>
                    <Trans>Segment</Trans>
                  </TableHead>
                  <TableHead className={HEAD}>
                    <Trans>Location</Trans>
                  </TableHead>
                  <TableHead className={HEAD}>
                    <Trans>Employees</Trans>
                  </TableHead>
                  <TableHead className={HEAD}>
                    <Trans>Tax regime</Trans>
                  </TableHead>
                  <TableHead className={HEAD}>
                    <Trans>Why</Trans>
                  </TableHead>
                  <TableHead className={HEAD} />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((candidate) => (
                  <CandidateRow
                    key={candidate.id}
                    candidate={candidate}
                    {...rowActions(candidate)}
                    checked={picked.has(candidate.id)}
                    onCheck={(on) =>
                      setPicked((current) => {
                        const next = new Set(current);
                        if (on) next.add(candidate.id);
                        else next.delete(candidate.id);
                        return next;
                      })
                    }
                    onOpen={() => setOpenId(candidate.id)}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
      <ExcludedList exclusions={discovery.exclusions} onRestore={discovery.restoreExclusion} />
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
