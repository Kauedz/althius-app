import type { Candidate } from "@althius/contracts";
import { PLATFORM_ACTION_CREDITS } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import {
  type DiscoveryFilters,
  describesSearch,
  filtersOf,
  fits,
  NO_FILTERS,
} from "../../lib/discovery/filters";
import {
  useDiscovery,
  useLgpd,
  useRounds,
  useSearchRunner,
} from "../../lib/discovery/use-discovery";
import { byFreshness } from "./candidate-evidence";
import { CnpjLookup } from "./cnpj-lookup";
import { type CandidateActions, CompanyPanel } from "./company-panel";
import { DiscoveryFiltersPanel } from "./discovery-filters";
import { DiscoveryMap, usePins } from "./discovery-map";
import { ExclusionsSheet } from "./exclusions-sheet";
import { LgpdDialog } from "./lgpd-dialog";
import { SaveSearchDialog } from "./save-search-dialog";
import { ActiveSearch, SavedSearches } from "./saved-searches";

const TERM_REQUIRED = "LGPD_ACCEPTANCE_REQUIRED";

/** Room the panel takes over the map on a wide screen: its width and its margin. */
const PANEL_INSET = 384;
const WIDE = "(min-width: 1024px)";

/** Whether the screen is wide enough for the panel to float over the map. */
function useWide() {
  const query = () => typeof window !== "undefined" && window.matchMedia?.(WIDE).matches === true;
  const [wide, setWide] = useState(query);
  useEffect(() => {
    const media = window.matchMedia?.(WIDE);
    if (!media) return;
    const update = () => setWide(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return wide;
}

/**
 * Discovery as a map: on the left the saved searches and the choices that describe a search and narrow what was
 * found; in the middle a street map with a pin on each company; floating over it the companies, grouped by niche, to
 * open, tick and send to Accounts. Sending needs the term; excluding drops the company and its branches for good.
 * Company data only; no person appears here.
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
  const wide = useWide();
  // When a search that was waiting for the worker finishes, the companies it found are read in.
  const waiting = rounds.rounds.some((round) => round.runRequested);
  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && !waiting) void discovery.reload();
    wasWaiting.current = waiting;
  }, [waiting, discovery.reload]);
  const [filters, setFilters] = useState<DiscoveryFilters>(() =>
    initialSignal ? { ...NO_FILTERS, signal: initialSignal } : NO_FILTERS,
  );
  const [roundId, setRoundId] = useState<string | null>(null);
  // Read from the list, so its last run and whether it waits to run stay current.
  const round = rounds.rounds.find((item) => item.id === roundId) ?? null;
  // Saving the choices as a search, or searching with them now.
  const [dialog, setDialog] = useState<"save" | "run" | null>(null);
  // The ids waiting for the term to be agreed to; sending goes on with them once it is.
  const [asking, setAsking] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | undefined>(undefined);

  const shown = discovery.candidates
    .filter((candidate) => fits(candidate, filters) && (!round || candidate.reason === round.name))
    .sort(byFreshness);
  const { pins, pinned } = usePins(shown);
  const opened = discovery.candidates.find((candidate) => candidate.id === openId);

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
      // One company sent on its own opens the account it became; several stay on the map.
      if (ids.length === 1) onOpenAccount(accountId);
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

  if (discovery.error) {
    return <p className="text-sm text-muted-foreground">{t`Couldn't load the companies`}</p>;
  }

  return (
    <div className="flex min-h-full flex-col gap-4 pb-4 lg:grid lg:h-full lg:min-h-[36rem] lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col gap-4 lg:overflow-y-auto lg:pr-1">
        <CnpjLookup
          onAdd={async (cnpj) => {
            const result = await discovery.addByCnpj(cnpj);
            if (result.candidate) setOpenId(result.candidate.id);
            return result.result;
          }}
        />
        <SavedSearches
          data={rounds}
          selectedId={round?.id ?? null}
          onSelect={(next) => {
            setRoundId(next.id);
            setFilters(filtersOf(next.criteria));
          }}
        />
        {round ? (
          <ActiveSearch
            round={round}
            bots={runner.bots}
            onRun={async (botId) => {
              await runner.ask(botId, round.name);
              onOpenBot(botId);
            }}
            onClose={() => {
              setRoundId(null);
              setFilters(NO_FILTERS);
            }}
          />
        ) : describesSearch(filters) ? (
          // The choices narrow the companies already here; finding new ones is a search, run now or saved for
          // later, which a reload would otherwise lose.
          <div className="flex flex-col gap-2 rounded-xl border border-dashed border-border bg-card px-3 py-2.5">
            <span className="text-[13px] text-muted-foreground">{t`This search isn't saved`}</span>
            <div className="flex gap-1.5">
              <Button size="xs" onClick={() => setDialog("run")}>
                {t`Search for companies`}
              </Button>
              <Button size="xs" variant="outline" onClick={() => setDialog("save")}>
                {t`Save search`}
              </Button>
            </div>
          </div>
        ) : null}
        <DiscoveryFiltersPanel
          filters={filters}
          onChange={(next) => {
            // Changing the choices makes another search than the saved one.
            setRoundId(null);
            setFilters(next);
          }}
        />
        <ExclusionsSheet exclusions={discovery.exclusions} onRestore={discovery.restoreExclusion} />
      </aside>
      <section className="relative flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card lg:block">
        <div className="h-80 shrink-0 lg:absolute lg:inset-0 lg:h-auto">
          <DiscoveryMap
            candidates={shown}
            pins={pins}
            active={activeId ?? openId ?? undefined}
            focus={openId ?? undefined}
            inset={wide ? PANEL_INSET : 0}
            actionsOf={actionsOf}
            onOpen={setOpenId}
            onHover={setActiveId}
          />
        </div>
        <CompanyPanel
          className="border-t border-border bg-background lg:absolute lg:top-3 lg:bottom-3 lg:left-3 lg:w-[22rem] lg:rounded-xl lg:border lg:shadow-lg"
          candidates={discovery.loading ? [] : shown}
          pinned={pinned}
          picked={picked}
          active={activeId}
          opened={opened}
          busy={busy}
          actionsOf={actionsOf}
          onPick={(id, on) =>
            setPicked((current) => {
              const next = new Set(current);
              if (on) next.add(id);
              else next.delete(id);
              return next;
            })
          }
          onPickAll={(on) => setPicked(on ? new Set(shown.map((item) => item.id)) : new Set())}
          onSendPicked={() => ask([...picked])}
          onDismissPicked={() => void act([...picked], (id) => discovery.dismiss(id))}
          onOpen={setOpenId}
          onHover={setActiveId}
          onLocate={discovery.locate}
        />
      </section>
      <SaveSearchDialog
        key={dialog ?? "closed"}
        open={dialog !== null}
        mode={dialog ?? "save"}
        filters={filters}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        onCreate={rounds.create}
        onRun={async (round) => {
          await rounds.run(round.id, PLATFORM_ACTION_CREDITS["discovery.search"]);
          // The search shows above the filters, waiting to run; its companies come in when it finishes.
          setRoundId(round.id);
        }}
      />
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
