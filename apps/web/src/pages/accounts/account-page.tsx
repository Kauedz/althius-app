import type {
  AccountDetail,
  AccountPendingSuggestion,
  CommitteeEnrichmentRequest,
  Signal,
} from "@althius/contracts";
import { signalScore, temperatureForSignalScore } from "@althius/contracts";
import { DEFAULT_BOT_AVATAR_COLOR } from "@althius/core";
import {
  Button,
  SignalPulse,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowUpRight, ChevronLeft, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAccountNotes } from "../../lib/accounts/use-account-notes";
import {
  useAccount,
  useAccountActions,
  useAccountInteractions,
  useAccountSignals,
  useAccounts,
} from "../../lib/accounts/use-accounts";
import { useCommitteeSources } from "../../lib/accounts/use-committee-sources";
import { useWorkspaceOwnership } from "../../lib/accounts/use-ownership";
import { useContactWatching } from "../../lib/accounts/use-reply-notices";
import { authClient } from "../../lib/auth";
import { useCrm } from "../../lib/crm/use-crm";
import type { RunnerBot } from "../../lib/discovery/use-discovery";
import { rpc } from "../../lib/rpc";
import { useGmailConnected } from "../../lib/sequences/use-sender-accounts";
import { useSequences } from "../../lib/sequences/use-sequences";
import { createSignalRoutine } from "../../lib/signals/use-signal-monitors";
import { SequenceTimeline } from "../sequences/sequence-timeline";
import { AccountActions } from "./account-actions";
import { AccountCommittee } from "./account-committee";
import { AccountContacts } from "./account-contacts";
import { AccountCrm } from "./account-crm";
import { AccountInteractions } from "./account-interactions";
import { AccountNotes } from "./account-notes";
import {
  CompanyMark,
  canTransferAccount,
  SignalScoreGauge,
  SignalScoreReasons,
  useTemperatureLabel,
} from "./account-parts";
import { AccountSection, NotFound, SectionEmpty } from "./account-section";
import { AccountSidebar } from "./account-sidebar";
import { AccountSignals } from "./account-signals";
import { AccountSite } from "./account-site";
import { BotDock } from "./bot-dock";
import type { CallIntelligenceActions } from "./call-intelligence";
import { CommitteeSearch } from "./committee-search";
import { InteractionTimeline } from "./interaction-timeline";

const LIST_PATH = "/app/contas";

type AccountTab = "signals" | "activity" | "contacts" | "sequences";

function parseTab(value: string | null, hasFocusContact: boolean): AccountTab {
  if (hasFocusContact) return "contacts";
  if (value === "activity" || value === "contacts" || value === "sequences") return value;
  return "signals";
}

function TabCount({ value }: { value: number }) {
  if (value <= 0) return null;
  return <span className="text-xs text-muted-foreground tabular-nums">{value}</span>;
}

function Header({
  account,
  signals,
  onSite,
  crmSlot,
}: {
  account: AccountDetail;
  /** The signals the bots collected, which make the score; the account's own number stands in until they load. */
  signals: Signal[];
  onSite: (domain: string | null) => Promise<void>;
  /** Where the account stands in the CRM, in the line under the name. */
  crmSlot?: ReactNode;
}) {
  const { t } = useLingui();
  const temperatureLabel = useTemperatureLabel();
  const scored = signals.length > 0 ? signalScore(signals, new Date()) : null;
  const score = scored?.score ?? account.signalScore ?? 0;
  // The signals the score is made of: fresh ones in full, older ones counting less.
  const captured = scored ? scored.fresh + scored.older : 0;
  const temperature = temperatureForSignalScore(score);
  return (
    <header className="flex items-start gap-4">
      <CompanyMark
        name={account.name}
        domain={account.domain}
        className="size-14 rounded-[12px] text-base shadow-[inset_0_0_0_0.5px_color-mix(in_oklab,var(--foreground)_16%,transparent)]"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h2 className="truncate text-[28px] leading-9 font-light tracking-tight sm:text-[32px]">
          {account.name}
        </h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted-foreground">
          <AccountSite
            domain={account.domain}
            archived={Boolean(account.archivedAt)}
            onSave={onSite}
          />
          {account.segment ? <span>{account.segment}</span> : null}
          {crmSlot}
        </div>
        {scored ? <SignalScoreReasons score={score} detail={scored} /> : null}
      </div>
      <div className="flex flex-col items-center gap-1.5">
        <SignalScoreGauge score={score} size="lg" {...(scored ? { detail: scored } : {})} />
        {scored ? (
          <span className="inline-flex items-center gap-2 text-xs whitespace-nowrap text-muted-foreground">
            <SignalPulse temperature={temperature} size={16} />
            {temperatureLabel(temperature)} ·{" "}
            {captured === 1 ? t`1 signal captured` : t`${captured} signals captured`}
          </span>
        ) : null}
      </div>
    </header>
  );
}

/** One account of the workspace: tabbed main workspace alongside a sticky details/location/registry sidebar. */
export function AccountPage({ accountId }: { accountId: string }) {
  const { t } = useLingui();
  const { me, members } = useWorkspaceOwnership();
  const {
    account,
    loading,
    notFound,
    refreshRegistry,
    clearRegistry,
    setLocation,
    setSite,
    setLink,
    lookupLocation,
    transfer,
    move,
    win,
    setNextStep,
  } = useAccount(accountId);
  const data = useAccounts();
  const { signals, removeSignal } = useAccountSignals(accountId);
  const {
    interactions,
    createInteraction,
    uploadInteractionAudio,
    acceptCallNote,
    discardCallNote,
    reprocessCallAnalysis,
    queueCallFollowUp,
  } = useAccountInteractions(accountId, {
    includeThreadStates: false,
  });
  const contactWatch = useContactWatching(accountId);
  const gmail = useGmailConnected();
  const crm = useCrm();
  const accountNotes = useAccountNotes(accountId);
  const contacts = data.contacts.filter((contact) => contact.accountId === accountId);
  const activeContacts = contacts.filter((contact) => contact.committeeStatus !== "suggested");
  const location = useLocation();
  const navigate = useNavigate();
  const actions = useAccountActions(accountId);
  const committeeSources = useCommitteeSources();
  const { sequences, act: actOnSequence } = useSequences({ accountId });
  const session = authClient.useSession();
  const from = (location.state as { from?: string } | null)?.from ?? LIST_PATH;
  const archived = Boolean(account?.archivedAt);
  const [params, setParams] = useSearchParams();
  const focusContact = params.get("contact");
  const activeTab = parseTab(params.get("tab"), Boolean(focusContact));
  const [pendingSuggestions, setPendingSuggestions] = useState<AccountPendingSuggestion[]>([]);
  const [committeeDock, setCommitteeDock] = useState<{
    bot: RunnerBot;
    sinceSeq: number;
    minimized: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const loader = rpc?.funnelTriggers?.accountSuggestions;
    if (!accountId || archived || typeof loader !== "function") {
      setPendingSuggestions([]);
      return;
    }
    void loader({ accountId })
      .then((items) => {
        if (active) setPendingSuggestions(items);
      })
      .catch(() => {
        if (active) setPendingSuggestions([]);
      });
    return () => {
      active = false;
    };
  }, [accountId, archived, sequences.length]);

  function openTab(next: AccountTab, contactId?: string) {
    const updated = new URLSearchParams(params);
    if (next === "signals") updated.delete("tab");
    else updated.set("tab", next);
    if (contactId) updated.set("contact", contactId);
    else updated.delete("contact");
    setParams(updated, { replace: true });
  }

  // Coming from a contact's name opens the Contacts tab scrolled to that contact, and marks the row briefly.
  useEffect(() => {
    if (!focusContact || activeTab !== "contacts" || loading || !account) return;
    const row = document.querySelector<HTMLElement>(`[data-contact-id="${focusContact}"]`);
    if (!row) return;
    row.scrollIntoView?.({ behavior: "smooth", block: "center" });
    row.dataset.found = "true";
    const timer = window.setTimeout(() => {
      delete row.dataset.found;
    }, 2800);
    return () => {
      window.clearTimeout(timer);
      delete row.dataset.found;
    };
  }, [focusContact, activeTab, loading, account, activeContacts.length]);

  const isOwnerOrAdmin = account ? canTransferAccount(account, me) : false;
  const canCreateSequence = Boolean(
    !account?.assignedUserId || account.assignedUserId === me?.userId || me?.isSpaceOwner,
  );
  const activityCount = interactions.length + accountNotes.notes.length;
  const callInteractions = interactions.filter(
    (entry) => entry.kind === "call" || Boolean(entry.callAnalysis),
  );
  const callActions: CallIntelligenceActions = {
    onAcceptNote: (input) => acceptCallNote(input),
    onDiscardNote: (interactionId) => discardCallNote(interactionId),
    onReprocess: (interactionId) => reprocessCallAnalysis(interactionId),
    onQueueFollowUp: (input) => queueCallFollowUp(input),
    onApplyNextStep: (note) => setNextStep({ nextStepNote: note }),
    onUploadAudio: (interactionId, file) => uploadInteractionAudio(interactionId, file),
  };

  const askBot = async (
    botId: string,
    text: string,
    agentContext?: string,
    enrichmentRequest?: CommitteeEnrichmentRequest,
  ) => {
    await actions.ask(botId, text, agentContext, enrichmentRequest);
    navigate(`/app/${botId}`);
  };

  /** Runs buying-committee enrichment in the side mini-chat so the person stays beside the contact list (G28 #5). */
  const askCommitteeBot = async (
    botId: string,
    text: string,
    agentContext?: string,
    enrichmentRequest?: CommitteeEnrichmentRequest,
  ) => {
    await actions.ask(botId, text, agentContext, enrichmentRequest);
    const chosen = actions.bots.find((item) => item.id === botId) ?? {
      id: botId,
      name: "Bot",
      color: DEFAULT_BOT_AVATAR_COLOR,
    };
    setCommitteeDock({ bot: chosen, sinceSeq: 0, minimized: false });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-6 pb-6">
      <Link
        to={from}
        className="inline-flex h-7 w-fit items-center gap-1 rounded-full pe-2.5 ps-1.5 text-[13px] text-muted-foreground transition-colors duration-[120ms] hover:bg-foreground/[0.05] hover:text-foreground"
      >
        <ChevronLeft size={16} strokeWidth={1.8} aria-hidden="true" />
        <Trans>Accounts</Trans>
      </Link>
      {notFound ? <NotFound /> : null}
      {!loading && account ? (
        <div className="grid min-h-0 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
          <div className="flex min-w-0 flex-col gap-4">
            <Header
              account={account}
              signals={signals}
              onSite={setSite}
              crmSlot={
                <AccountCrm
                  link={account.crmLink}
                  connected={crm.destinations.length > 0}
                  archived={archived}
                  onCheck={() => crm.check(account.id)}
                  onConfirm={(provider, externalId) =>
                    crm.confirm(account.id, provider, externalId)
                  }
                />
              }
            />
            <AccountActions
              account={account}
              contacts={activeContacts}
              signals={signals}
              bots={actions.bots}
              hasSequence={sequences.some((sequence) => sequence.status !== "ended")}
              canCreateSequence={canCreateSequence}
              showEnrich={false}
              onAsk={askBot}
              onSchedule={createSignalRoutine}
              onMarkInCrm={actions.markInCrm}
            />
            {!archived && pendingSuggestions.length > 0 ? (
              <div
                className="ui-card flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm"
                data-testid="account-suggested-next-step"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Zap size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="font-medium text-foreground">
                    <Trans>Suggested next step</Trans>
                  </span>
                  <span className="truncate text-muted-foreground">
                    {pendingSuggestions[0]?.summary ?? pendingSuggestions[0]?.title}
                  </span>
                </div>
                <Link
                  to={
                    pendingSuggestions[0]?.kind === "sequence" && pendingSuggestions[0]?.sequenceId
                      ? `/app/sequencias/${pendingSuggestions[0].sequenceId}`
                      : "/app/aprovacoes"
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-foreground hover:underline"
                >
                  <Trans>Review in Approvals</Trans>
                  <ArrowUpRight size={13} aria-hidden="true" />
                </Link>
              </div>
            ) : null}
            {archived ? (
              <div className="ui-card flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span>
                  <Trans>This account is archived</Trans>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void data.restoreAccount(account.id)}
                >
                  <Trans>Restore</Trans>
                </Button>
              </div>
            ) : null}

            <Tabs
              value={activeTab}
              onValueChange={(next) => openTab(next as AccountTab)}
              className="gap-4"
            >
              <TabsList variant="segmented" className="max-w-full justify-start overflow-x-auto">
                <TabsTrigger value="signals" className="gap-1.5">
                  <Trans>Signals</Trans>
                  <TabCount value={signals.length} />
                </TabsTrigger>
                <TabsTrigger value="activity" className="gap-1.5">
                  <Trans>Interactions & notes</Trans>
                  <TabCount value={activityCount} />
                </TabsTrigger>
                <TabsTrigger value="contacts" className="gap-1.5">
                  <Trans>Contacts</Trans>
                  <TabCount value={activeContacts.length} />
                </TabsTrigger>
                <TabsTrigger value="sequences" className="gap-1.5">
                  <Trans>Sequences</Trans>
                  <TabCount value={sequences.length} />
                </TabsTrigger>
              </TabsList>

              <TabsContent value="signals" className="flex flex-col">
                <AccountSection id="signals" className="border-b-0 pt-1">
                  <AccountSignals
                    signals={signals}
                    onRemove={
                      archived
                        ? undefined
                        : async (id) => {
                            try {
                              await removeSignal(id);
                            } catch {
                              toast.error(t`Could not remove signal`);
                            }
                          }
                    }
                  />
                </AccountSection>
              </TabsContent>

              <TabsContent value="activity" className="flex flex-col">
                <AccountSection
                  id="notes"
                  title={<Trans>Notes</Trans>}
                  count={accountNotes.notes.length || undefined}
                  className="border-b-0 pt-1"
                >
                  <AccountNotes
                    notes={accountNotes.notes}
                    archived={archived}
                    inCrm={account.crmLink?.status === "active"}
                    onAdd={accountNotes.add}
                    onEdit={accountNotes.edit}
                    onRemove={accountNotes.remove}
                    onRefresh={accountNotes.refresh}
                  />
                </AccountSection>
                <AccountSection
                  id="interactions"
                  title={<Trans>Interactions</Trans>}
                  count={interactions.length || undefined}
                  className="border-b-0"
                >
                  {callInteractions.length > 0 ? (
                    <div className="mb-4" data-testid="account-call-timeline">
                      <InteractionTimeline
                        interactions={callInteractions}
                        contacts={contacts}
                        gmail={gmail}
                        archived={archived}
                        defaultExpandCalls
                        callActions={callActions}
                      />
                    </div>
                  ) : null}
                  <AccountInteractions
                    accountId={account.id}
                    interactions={interactions}
                    contacts={contacts}
                    archived={archived}
                    onCreate={createInteraction}
                    callActions={callActions}
                    watching={contactWatch.watching}
                    onWatch={(contactId, next) =>
                      void contactWatch.watch(contactId, next).catch(() => undefined)
                    }
                    gmail={gmail}
                  />
                </AccountSection>
              </TabsContent>

              <TabsContent value="contacts" className="flex flex-col">
                <AccountSection id="contacts" className="border-b-0 pt-1">
                  <AccountContacts
                    account={account}
                    contacts={activeContacts}
                    onCreate={data.createContact}
                    onUpdate={data.updateContact}
                    onDelete={data.deleteContacts}
                    onAddHandle={data.addContactHandle}
                    onRemoveHandle={data.removeContactHandle}
                    {...(archived
                      ? {}
                      : {
                          watch: {
                            watching: contactWatch.watching,
                            onChange: (contactId: string, next: boolean) =>
                              void contactWatch.watch(contactId, next).catch(() => undefined),
                          },
                        })}
                  />
                </AccountSection>
                <AccountSection
                  id="committee"
                  title={<Trans>Buying committee</Trans>}
                  className="border-b-0"
                >
                  {archived ? null : (
                    <CommitteeSearch
                      account={account}
                      contacts={contacts}
                      bots={actions.bots}
                      connectors={committeeSources.connectors}
                      onConnect={committeeSources.connect}
                      onSaveTregKey={committeeSources.saveTregKey}
                      onSaveByokProvider={committeeSources.saveByokProvider}
                      lgpd={committeeSources.lgpd}
                      onAsk={askCommitteeBot}
                    />
                  )}
                  <div
                    className={
                      committeeDock
                        ? "grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]"
                        : "flex flex-col gap-3"
                    }
                    data-testid="committee-workspace"
                  >
                    <div className="flex min-w-0 flex-col gap-3">
                      <AccountCommittee contacts={contacts} onDecide={data.decideContact} />
                    </div>
                    {committeeDock ? (
                      <div className="flex flex-col gap-2" data-testid="committee-bot-dock">
                        <BotDock
                          bot={committeeDock.bot}
                          sinceSeq={committeeDock.sinceSeq}
                          minimized={committeeDock.minimized}
                          onMinimizedChange={(minimized) =>
                            setCommitteeDock((prev) => (prev ? { ...prev, minimized } : null))
                          }
                          onClose={() => setCommitteeDock(null)}
                          onOpenChat={() => navigate(`/app/${committeeDock.bot.id}`)}
                          className="w-full"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => navigate(`/app/${committeeDock.bot.id}`)}
                        >
                          <Trans>Go to bot</Trans>
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </AccountSection>
              </TabsContent>

              <TabsContent value="sequences" className="flex flex-col">
                <AccountSection id="sequence" className="border-b-0 pt-1">
                  {sequences.length === 0 ? (
                    <SectionEmpty>
                      <Trans>No sequence</Trans>
                    </SectionEmpty>
                  ) : (
                    sequences.map((sequence) => (
                      <SequenceTimeline
                        key={sequence.id}
                        sequence={sequence}
                        contacts={contacts}
                        senderName={session.data?.user.name}
                        onAction={actOnSequence}
                      />
                    ))
                  )}
                </AccountSection>
              </TabsContent>
            </Tabs>
          </div>

          <AccountSidebar
            account={account}
            contacts={contacts}
            activeContacts={activeContacts}
            members={members}
            canTransfer={isOwnerOrAdmin}
            archived={archived}
            onMove={move}
            onWin={win}
            onTransfer={transfer}
            onSite={setSite}
            onLink={setLink}
            onLocationSave={setLocation}
            onLocationLookup={lookupLocation}
            onRegistryRefresh={refreshRegistry}
            onRegistryClear={clearRegistry}
            onOpenContacts={() => openTab("contacts")}
            onFocusContact={(contactId) => openTab("contacts", contactId)}
          />
        </div>
      ) : null}
    </div>
  );
}
