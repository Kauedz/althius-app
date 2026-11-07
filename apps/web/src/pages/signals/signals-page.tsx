import type { SignalType } from "@althius/core/signal-catalog";
import {
  SIGNAL_FAMILIES,
  SIGNAL_NICHES,
  signalCollector,
  signalTypesToFollow,
} from "@althius/core/signal-catalog";
import {
  buttonVariants,
  cn,
  NativeSelect,
  NativeSelectOption,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { Link } from "react-router-dom";
import { rpc } from "../../lib/rpc";
import { useSignalMonitors } from "../../lib/signals/use-signal-monitors";
import { useSignalOverview } from "../../lib/signals/use-signal-overview";
import { useSignalConnections } from "../../lib/signals/use-signal-setup";
import { MySignals } from "./my-signals";
import { ProspectingSignals } from "./prospecting-signals";
import { SignalCard } from "./signal-card";
import { SignalDialog } from "./signal-dialog";
import { SignalOfTheWeek } from "./signal-of-the-week";
import { SignalShelf } from "./signal-shelf";
import { forYourNiche, mostActive, signalOfTheWeek } from "./signal-shelves";
import { WhenNear } from "./when-near";

/**
 * What the bot is asked to do each time the monitor runs. A signal with its own collector is read through
 * signal_collect, so the bot only judges the evidence; the hidden customer drafts tests a person approves; the rest
 * is searched for on the web.
 */
function useMonitorPrompt() {
  const { t } = useLingui();
  return (type: SignalType) => {
    const intro = t`Monitor this buying signal for the accounts in my account list: ${type.name}. ${type.description}`;
    const collector = signalCollector(type.id);
    if (collector.kind === "active-probe") {
      return [
        intro,
        t`First call probe_pending and score each test with probe_score: mark which replies came from a bot or auto-responder (instant generic greeting, a "digite 1" menu, canned text, nothing about what was asked, repeated templates) and what gave it away, whether a reply used the specifics of the question, the quality of the answer from 1 to 5, and a one-line summary. A bot answering, a slow human or a generic answer make the company a good prospect: say so in the summary.`,
        t`Then call probe_candidates and, within what is left this month, draft one test per account with probe_propose: a short, natural WhatsApp message in Portuguese that a real customer of that company would send about its product or service. Never mention Althius or sales. Numbers without WhatsApp are skipped for free. A person approves each test before it is sent, so tell me how many drafts are waiting and how many numbers had no WhatsApp.`,
      ].join("\n\n");
    }
    if (collector.sources.length > 0) {
      return [
        intro,
        t`Go through the accounts with account_list. For each one, call signal_collect with typeId "${type.id}" and the accountId (add its LinkedIn, Instagram or Facebook when you know them). Read the evidence it returns and record with signal_add only what really shows this signal since the last run, passing typeId, evidenceUrl, snippet, publishedAt, confidence and dedupeKey. Tell me how many you recorded.`,
      ].join("\n\n");
    }
    return [
      intro,
      t`Go through the accounts with account_list, check whether the signal happened since the last run, and record each new one with signal_add (accountId, a short phrase, the source). Skip what is already recorded, and tell me how many you recorded.`,
    ].join("\n\n");
  };
}

/** The signals the bots can watch for, on shelves, and the ones they already do. */
export function SignalsPage() {
  const { t } = useLingui();
  const { bots, monitors, add, setActive } = useSignalMonitors();
  const { detections, hotAccounts, activeSequences } = useSignalOverview();
  const monitorPrompt = useMonitorPrompt();
  const connections = useSignalConnections();
  const [niche, setNiche] = useState("");
  // Monitoring watches the accounts the workspace has; prospecting finds companies it does not have yet.
  const [view, setView] = useState<"monitoring" | "prospecting">("monitoring");
  const [opened, setOpened] = useState<SignalType | null>(null);

  const monitoredNames = new Set(monitors.map((monitor) => monitor.name));
  const activeOf = (type: SignalType) =>
    monitors.filter((monitor) => monitor.name === type.name && monitor.active).length;
  const monitorOf = (type: SignalType) => monitors.find((monitor) => monitor.name === type.name);
  const openedMonitor = opened ? monitorOf(opened) : undefined;
  const followed = signalTypesToFollow();
  const week = signalOfTheWeek(followed, monitoredNames, new Date());
  const active = mostActive(followed, monitors);
  const narrowed = followed.filter((type) => !niche || type.nicheIds.includes(niche));

  const cards = (types: SignalType[]) =>
    types.map((type) => (
      <SignalCard
        key={type.id}
        type={type}
        active={activeOf(type)}
        onOpen={setOpened}
        className="w-60 shrink-0 sm:w-64"
      />
    ));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-auto px-6 pb-6">
      <Tabs value={view} onValueChange={(next) => setView(next as typeof view)}>
        <TabsList variant="line">
          <TabsTrigger value="monitoring">{t`Account monitoring`}</TabsTrigger>
          <TabsTrigger value="prospecting">{t`Prospecting`}</TabsTrigger>
        </TabsList>
      </Tabs>
      {view === "prospecting" ? <ProspectingSignals /> : null}
      {view === "monitoring" && week ? (
        <SignalOfTheWeek
          type={week}
          active={activeOf(week)}
          detections={detections}
          onOpen={setOpened}
        />
      ) : null}
      {view === "monitoring" ? (
        <>
          <MySignals
            monitors={monitors}
            hotAccounts={hotAccounts}
            activeSequences={activeSequences}
            onToggle={setActive}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <NativeSelect
              aria-label={t`Niche`}
              value={niche}
              onChange={(event) => setNiche(event.target.value)}
            >
              <NativeSelectOption value="">{t`All niches`}</NativeSelectOption>
              {SIGNAL_NICHES.map((item) => (
                <NativeSelectOption key={item.id} value={item.id}>
                  {item.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {bots[0] ? (
              <Link
                to={`/app/${bots[0].id}`}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                {t`Describe a signal`}
              </Link>
            ) : null}
          </div>
          <SignalShelf id="niche" title={t`For your niche`}>
            {cards(forYourNiche(followed, niche))}
          </SignalShelf>
          {active.length > 0 ? (
            <SignalShelf id="most-active" title={t`Most active`}>
              {cards(active)}
            </SignalShelf>
          ) : null}
          {SIGNAL_FAMILIES.map((family) => {
            const inFamily = narrowed.filter((type) => type.familyId === family.id);
            return inFamily.length > 0 ? (
              <WhenNear key={family.id}>
                <SignalShelf id={`family-${family.id}`} title={family.name}>
                  {cards(inFamily)}
                </SignalShelf>
              </WhenNear>
            ) : null;
          })}
        </>
      ) : null}
      <SignalDialog
        type={opened}
        bots={bots}
        monitored={opened ? monitoredNames.has(opened.name) : false}
        connected={connections.connected}
        canManage={connections.canManage}
        apifyAvailable={connections.apifyAvailable}
        onAdd={(botId, selected, schedule) =>
          add({ botId, name: selected.name, prompt: monitorPrompt(selected), schedule })
        }
        onConnectApify={connections.connectApify}
        onDraftNow={
          openedMonitor
            ? async () => {
                await rpc.routines.testRun({ routineId: openedMonitor.routineId });
              }
            : undefined
        }
        onClose={() => setOpened(null)}
      />
    </div>
  );
}
