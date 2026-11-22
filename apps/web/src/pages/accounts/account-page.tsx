import type {
  AccountDetail,
  AccountPendingSuggestion,
  CommitteeEnrichmentRequest,
  MeetingBooking,
} from "@althius/contracts";
import { Badge, Button, Tabs, TabsContent, TabsList, TabsTrigger, toast } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowUpRight, Calendar, Check, ChevronLeft, UserX, Zap } from "lucide-react";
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
import { usePendingApprovals } from "../../lib/approvals/use-pending-approvals";
import { authClient } from "../../lib/auth";
import { useCrm } from "../../lib/crm/use-crm";
import { AGENDA_ENABLED, INBOX_ENABLED } from "../../lib/features";
import { rpc } from "../../lib/rpc";
import { useGmailConnected, useSenderAccounts } from "../../lib/sequences/use-sender-accounts";
import { useSequences } from "../../lib/sequences/use-sequences";
import { SequenceTimeline } from "../sequences/sequence-timeline";
import { AccountActions, EnrichAccountAction } from "./account-actions";
import { AccountCommittee } from "./account-committee";
import { AccountContacts } from "./account-contacts";
import { AccountCrm } from "./account-crm";
import { AccountInteractions } from "./account-interactions";
import { AccountNotes } from "./account-notes";
import { CompanyMark, canTransferAccount, FitLabel, HeatBadge, HeatReasons } from "./account-parts";
import { AccountSection, NotFound, SectionEmpty } from "./account-section";
import { AccountSidebar } from "./account-sidebar";
import { AccountSignals } from "./account-signals";
import { AccountSite } from "./account-site";
import { CommitteeSearch } from "./committee-search";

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
  onSite,
  crmSlot,
}: {
  account: AccountDetail;
  onSite: (domain: string | null) => Promise<void>;
  /** Where the account stands in the CRM, in the line under the name. */
  crmSlot?: ReactNode;
}) {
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
          <HeatBadge fit={account.fit} hotSignals={account.hotSignals} />
          <FitLabel fit={account.fit} />
        </div>
        <HeatReasons fit={account.fit} hotSignals={account.hotSignals} />
      </div>
    </header>
  );
}

/** One account of the workspace: tabbed main workspace alongside a sticky details/location/registry sidebar. */
export function AccountPage({ accountId }: { accountId: string }) {
  const { t, i18n } = useLingui();
  const { me, members } = useWorkspaceOwnership();
  const {
    account,
    loading,
    notFound,
    refreshRegistry,
    clearRegistry,
    setLocation,
    setSite,
    lookupLocation,
    transfer,
    move,
    win,
  } = useAccount(accountId);
  const data = useAccounts();
  const { signals } = useAccountSignals(accountId);
  const { interactions, threadStates, createInteraction, markThreadRead, assignThread, sendReply } =
    useAccountInteractions(accountId);
  const contactWatch = useContactWatching(accountId);
  const gmail = useGmailConnected();
  const sender = useSenderAccounts({ enabled: INBOX_ENABLED });
  const pending = usePendingApprovals({ enabled: INBOX_ENABLED });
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
  const [accountBookings, setAccountBookings] = useState<MeetingBooking[]>([]);

  useEffect(() => {
    if (!AGENDA_ENABLED) {
      setAccountBookings([]);
      return;
    }
    let active = true;
    const loader = rpc?.bookings?.list;
    if (!accountId || typeof loader !== "function") {
      setAccountBookings([]);
      return;
    }
    void loader({ accountId, limit: 10 })
      .then((items) => {
        if (active) setAccountBookings(items);
      })
      .catch(() => {
        if (active) setAccountBookings([]);
      });
    return () => {
      active = false;
    };
  }, [accountId, interactions.length]);

  async function updateBookingStatus(id: string, status: "done" | "no_show" | "cancelled") {
    const updater = rpc?.bookings?.updateStatus;
    if (typeof updater !== "function") return;
    try {
      const updated = await updater({ id, status });
      setAccountBookings((prev) => prev.map((b) => (b.id === id ? updated : b)));
      if (status === "no_show") {
        toast.success(t`Marked as no-show — reschedule draft placed in Approvals`);
      } else if (status === "done") {
        toast.success(t`Meeting marked as completed`);
      }
    } catch {
      toast.error(t`Could not update meeting`);
    }
  }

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

  const askBot = async (
    botId: string,
    text: string,
    agentContext?: string,
    enrichmentRequest?: CommitteeEnrichmentRequest,
  ) => {
    await actions.ask(botId, text, agentContext, enrichmentRequest);
    navigate(`/app/${botId}`);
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
                  <AccountSignals signals={signals} />
                </AccountSection>
              </TabsContent>

              <TabsContent value="activity" className="flex flex-col">
                {AGENDA_ENABLED && accountBookings.length > 0 ? (
                  <AccountSection
                    id="meetings"
                    title={<Trans>Scheduled meetings</Trans>}
                    count={accountBookings.length}
                    className="border-b-0 pt-1"
                  >
                    <ul className="flex flex-col gap-2" data-testid="account-bookings">
                      {accountBookings.map((booking) => (
                        <li
                          key={booking.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm"
                        >
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <Calendar
                              size={14}
                              className="shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <span className="font-medium">{booking.calendarName}</span>
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {new Date(booking.startsAt).toLocaleString(i18n?.locale, {
                                timeZone: booking.timezone,
                                day: "2-digit",
                                month: "short",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                            <Badge
                              variant={
                                booking.status === "done"
                                  ? "secondary"
                                  : booking.status === "no_show" || booking.status === "cancelled"
                                    ? "destructive"
                                    : "outline"
                              }
                            >
                              {booking.status === "done"
                                ? t`Completed`
                                : booking.status === "no_show"
                                  ? t`No-show`
                                  : booking.status === "cancelled"
                                    ? t`Cancelled`
                                    : t`Scheduled`}
                            </Badge>
                          </div>
                          {booking.status === "scheduled" && !archived ? (
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void updateBookingStatus(booking.id, "done")}
                              >
                                <Check size={13} aria-hidden="true" />
                                <Trans>Completed</Trans>
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void updateBookingStatus(booking.id, "no_show")}
                              >
                                <UserX size={13} aria-hidden="true" />
                                <Trans>No-show</Trans>
                              </Button>
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </AccountSection>
                ) : null}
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
                  <AccountInteractions
                    accountId={account.id}
                    interactions={interactions}
                    contacts={contacts}
                    archived={archived}
                    onCreate={createInteraction}
                    watching={contactWatch.watching}
                    onWatch={(contactId, next) =>
                      void contactWatch.watch(contactId, next).catch(() => undefined)
                    }
                    gmail={gmail}
                    {...(INBOX_ENABLED
                      ? {
                          accounts: [account],
                          threadStates,
                          senderAccounts: sender.accounts,
                          members,
                          currentUserId: me?.userId ?? null,
                          pendingSequences: sequences.filter(
                            (sequence) => sequence.status === "proposed",
                          ),
                          pendingApprovals: pending.approvals,
                          onMarkRead: markThreadRead,
                          onAssignThread: assignThread,
                          onSendReply: sendReply,
                          onApproveSequence: (id: string) => actOnSequence("approve", id),
                          onRejectSequence: (id: string) => actOnSequence("reject", id),
                          onAnswerApproval: pending.answer,
                          onOpenSequences: () => navigate("/app/sequencias"),
                          onOpenApprovals: () => navigate("/app/aprovacoes"),
                        }
                      : {})}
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
                  <EnrichAccountAction account={account} bots={actions.bots} onAsk={askBot} />
                  {archived ? null : (
                    <CommitteeSearch
                      account={account}
                      contacts={contacts}
                      bots={actions.bots}
                      connectors={committeeSources.connectors}
                      onConnect={committeeSources.connect}
                      lgpd={committeeSources.lgpd}
                      onAsk={askBot}
                    />
                  )}
                  <AccountCommittee contacts={contacts} onDecide={data.decideContact} />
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
