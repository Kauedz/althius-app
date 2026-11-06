import type { Candidate, Exclusion } from "@althius/contracts";
import { Button, ToggleGroup, ToggleGroupItem } from "@althius/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@althius/ui-web/components/ui/table";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { useDiscovery, useLgpd, useRounds } from "../../lib/discovery/use-discovery";
import type { BrazilStateCode } from "../../lib/maps/brazil-states";
import { DiscoveryMap, stateOfCandidate } from "./discovery-map";
import { LgpdDialog } from "./lgpd-dialog";
import { RoundsPanel } from "./rounds-panel";

const TERM_REQUIRED = "LGPD_ACCEPTANCE_REQUIRED";

function placeOf(candidate: Candidate): string | null {
  const { city, state } = candidate.location ?? {};
  return [city, state].filter(Boolean).join(" - ") || null;
}

function CandidateRow({
  candidate,
  busy,
  failed,
  onSend,
  onDismiss,
  onExclude,
}: {
  candidate: Candidate;
  busy: boolean;
  failed: boolean;
  onSend: () => void;
  onDismiss: () => void;
  onExclude: () => void;
}) {
  const place = placeOf(candidate);
  return (
    <TableRow>
      <TableCell className="max-w-64">
        <div className="flex flex-col">
          <span className="truncate font-medium">{candidate.name}</span>
          {candidate.domain ? (
            <span className="truncate text-xs text-muted-foreground">{candidate.domain}</span>
          ) : null}
        </div>
      </TableCell>
      <TableCell>{candidate.segment ?? <span className="text-muted-foreground">—</span>}</TableCell>
      <TableCell>
        {place ?? (
          <span className="text-muted-foreground">
            <Trans>No address</Trans>
          </span>
        )}
      </TableCell>
      <TableCell className="max-w-72 text-muted-foreground">{candidate.reason ?? "—"}</TableCell>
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
 * The companies bots and people proposed, with what to do with each: send to Accounts (after the term), dismiss, or
 * exclude it and its branches for good. Company data only; no person appears here.
 */
export function DiscoveryTab({ onOpenAccount }: { onOpenAccount: (accountId: string) => void }) {
  const { t } = useLingui();
  const discovery = useDiscovery();
  const lgpd = useLgpd("discovery_send");
  const rounds = useRounds();
  // When a search that was waiting for the worker finishes, the companies it found are read in.
  const waiting = rounds.rounds.some((round) => round.runRequested);
  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && !waiting) void discovery.reload();
    wasWaiting.current = waiting;
  }, [waiting, discovery.reload]);
  const [asking, setAsking] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "map">("list");
  const [stateFilter, setStateFilter] = useState<BrazilStateCode | undefined>(undefined);
  const shown = stateFilter
    ? discovery.candidates.filter((candidate) => stateOfCandidate(candidate) === stateFilter)
    : discovery.candidates;

  async function act(id: string, action: () => Promise<void>) {
    if (busyId) return;
    setBusyId(id);
    setFailedId(null);
    try {
      await action();
    } catch {
      setFailedId(id);
    } finally {
      setBusyId(null);
    }
  }

  async function send(id: string) {
    try {
      onOpenAccount(await discovery.send(id));
    } catch (error) {
      // The term changed or was never agreed to: the server says so, and the person is asked.
      if ((error as { message?: string }).message === TERM_REQUIRED) {
        setAsking(id);
        return;
      }
      throw error;
    }
  }

  function ask(id: string) {
    if (lgpd.remembered) void act(id, () => send(id));
    else setAsking(id);
  }

  if (discovery.error) {
    return (
      <p className="text-sm text-muted-foreground">
        <Trans>Couldn't load the companies</Trans>
      </p>
    );
  }

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <RoundsPanel data={rounds} />
      {discovery.candidates.length > 0 ? (
        <ToggleGroup
          value={[view]}
          onValueChange={(next) => {
            const value = next[0];
            if (value === "list" || value === "map") setView(value);
          }}
          aria-label={t`View`}
          className="self-start rounded-lg bg-muted p-1"
        >
          <ToggleGroupItem value="list" className="text-[13px] aria-pressed:bg-background">
            <Trans>List</Trans>
          </ToggleGroupItem>
          <ToggleGroupItem value="map" className="text-[13px] aria-pressed:bg-background">
            <Trans>Map</Trans>
          </ToggleGroupItem>
        </ToggleGroup>
      ) : null}
      {view === "map" && discovery.candidates.length > 0 ? (
        <DiscoveryMap
          candidates={discovery.candidates}
          selected={stateFilter}
          onSelect={setStateFilter}
          onLocate={discovery.locate}
        />
      ) : null}
      {!discovery.loading && discovery.candidates.length === 0 ? (
        <p className="font-hand text-lg text-muted-foreground">
          <Trans>No companies to review</Trans>
        </p>
      ) : (
        <div className="min-h-0 overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <Trans>Company</Trans>
                </TableHead>
                <TableHead>
                  <Trans>Segment</Trans>
                </TableHead>
                <TableHead>
                  <Trans>Location</Trans>
                </TableHead>
                <TableHead>
                  <Trans>Why</Trans>
                </TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((candidate) => (
                <CandidateRow
                  key={candidate.id}
                  candidate={candidate}
                  busy={busyId !== null}
                  failed={failedId === candidate.id}
                  onSend={() => ask(candidate.id)}
                  onDismiss={() => void act(candidate.id, () => discovery.dismiss(candidate.id))}
                  onExclude={() => void act(candidate.id, () => discovery.exclude(candidate.id))}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <ExcludedList exclusions={discovery.exclusions} onRestore={discovery.restoreExclusion} />
      <LgpdDialog
        open={asking !== null}
        onCancel={() => setAsking(null)}
        onAgree={async (remember) => {
          const id = asking;
          if (!id) return;
          await lgpd.accept(remember);
          setAsking(null);
          await act(id, () => send(id));
        }}
      />
    </div>
  );
}
