import type { AccountDetail, SpaceMembersView } from "@althius/contracts";
import { Button, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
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
import { authClient } from "../../lib/auth";
import { useCrm } from "../../lib/crm/use-crm";
import { useSpaceQueries } from "../../lib/query";
import { useGmailConnected } from "../../lib/sequences/use-sender-accounts";
import { useSequences } from "../../lib/sequences/use-sequences";
import { SequenceTimeline } from "../sequences/sequence-timeline";
import { AccountActions } from "./account-actions";
import { AccountCommittee } from "./account-committee";
import { AccountContacts } from "./account-contacts";
import { AccountCrm } from "./account-crm";
import { AccountInteractions } from "./account-interactions";
import { AccountLocationSection } from "./account-location";
import { AccountNotes } from "./account-notes";
import { CompanyMark, FitLabel, HeatBadge, HeatReasons } from "./account-parts";
import { AccountRegistry } from "./account-registry";
import { AccountSection, NotFound, SectionEmpty } from "./account-section";
import { AccountSignals } from "./account-signals";
import { AccountSite } from "./account-site";
import { CommitteeSearch } from "./committee-search";

const LIST_PATH = "/app/contas";

function Header({
  account,
  members = [],
  canTransfer = false,
  onTransfer,
  onSite,
  crmSlot,
}: {
  account: AccountDetail;
  members?: Array<{ userId: string; name: string }>;
  canTransfer?: boolean;
  onTransfer?: (userId: string) => Promise<void>;
  onSite: (domain: string | null) => Promise<void>;
  /** Where the account stands in the CRM, in the line under the name. */
  crmSlot?: ReactNode;
}) {
  const { t } = useLingui();
  const [transferring, setTransferring] = useState(false);

  return (
    <header className="flex items-start gap-4 border-b border-border pb-6">
      <CompanyMark
        name={account.name}
        domain={account.domain}
        className="size-11 rounded-md text-sm"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <h2 className="truncate text-4xl leading-none font-medium">{account.name}</h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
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
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {account.createdByName ? <p>{t`Created by ${account.createdByName}`}</p> : null}
          {account.assignedUserName ? (
            <span className="rounded bg-muted px-2 py-0.5 font-medium text-foreground">
              {t`Owner: ${account.assignedUserName}`}
            </span>
          ) : (
            <span className="rounded bg-muted px-2 py-0.5 italic text-muted-foreground">
              {t`Unassigned`}
            </span>
          )}
          {canTransfer && members.length > 1 && onTransfer ? (
            <div className="flex items-center gap-1.5">
              <label htmlFor="transfer-user" className="text-xs text-muted-foreground">
                <Trans>Transfer to:</Trans>
              </label>
              <NativeSelect
                id="transfer-user"
                size="sm"
                aria-label={t`Transfer lead to member`}
                disabled={transferring}
                value={account.assignedUserId ?? ""}
                onChange={async (e) => {
                  const newUserId = e.target.value;
                  if (!newUserId || newUserId === account.assignedUserId) return;
                  setTransferring(true);
                  try {
                    await onTransfer(newUserId);
                  } finally {
                    setTransferring(false);
                  }
                }}
              >
                <NativeSelectOption value="" disabled>
                  {t`Select member`}
                </NativeSelectOption>
                {members.map((m) => (
                  <NativeSelectOption key={m.userId} value={m.userId}>
                    {m.name || m.userId}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

/** One account of the workspace, on a single scroll. Sections are added below the header. */
export function AccountPage({ accountId }: { accountId: string }) {
  const queries = useSpaceQueries();
  const meQuery = useQuery(
    queries.me?.queryOptions
      ? queries.me.queryOptions()
      : { queryKey: ["me"], queryFn: async () => null },
  );
  const me = meQuery.data;
  const membersQuery = useQuery(
    queries.spaces?.members?.list?.queryOptions
      ? queries.spaces.members.list.queryOptions()
      : {
          queryKey: ["spaces", "members"],
          queryFn: async (): Promise<SpaceMembersView> => ({
            members: [],
            invitations: [],
            seats: { used: 0, limit: null },
            canManage: false,
            yourRole: "member",
          }),
        },
  );
  const members = membersQuery.data?.members ?? [];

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
  } = useAccount(accountId);
  const data = useAccounts();
  const { signals } = useAccountSignals(accountId);
  const { interactions, createInteraction, flipInteraction } = useAccountInteractions(accountId);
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
  const [params] = useSearchParams();
  const focusContact = params.get("contact");
  // Coming from a contact's name opens the page scrolled to that contact, and marks the row for a moment.
  useEffect(() => {
    if (!focusContact || loading || !account) return;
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
  }, [focusContact, loading, account, activeContacts.length]);

  const currentOwner = account?.assignedUserId || account?.createdByUserId;
  const isDirectOwner = currentOwner === me?.userId;
  const isOwnerOrAdmin = Boolean(isDirectOwner || me?.isSpaceOwner || me?.isAdmin);
  const canCreateSequence = Boolean(
    !account?.assignedUserId || account.assignedUserId === me?.userId || me?.isSpaceOwner,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-6 pb-6">
      <Link
        to={from}
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft size={16} strokeWidth={1.8} aria-hidden="true" />
        <Trans>Accounts</Trans>
      </Link>
      {notFound ? <NotFound /> : null}
      {!loading && account ? (
        <>
          <Header
            account={account}
            members={members}
            canTransfer={isOwnerOrAdmin}
            onTransfer={transfer}
            onSite={setSite}
            crmSlot={
              <AccountCrm
                link={account.crmLink}
                connected={crm.destinations.length > 0}
                archived={archived}
                onCheck={() => crm.check(account.id)}
                onConfirm={(provider, externalId) => crm.confirm(account.id, provider, externalId)}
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
            onAsk={async (botId, text, agentContext) => {
              await actions.ask(botId, text, agentContext);
              navigate(`/app/${botId}`);
            }}
            onMarkInCrm={actions.markInCrm}
          />
          {archived ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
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
          <AccountSection
            id="signals"
            title={<Trans>Signals</Trans>}
            count={signals.length || undefined}
          >
            <AccountSignals signals={signals} />
          </AccountSection>
          <AccountSection
            id="contacts"
            title={<Trans>Contacts</Trans>}
            count={activeContacts.length || undefined}
          >
            <AccountContacts
              account={account}
              contacts={activeContacts}
              onCreate={data.createContact}
              onUpdate={data.updateContact}
              onDelete={data.deleteContacts}
              onAddHandle={data.addContactHandle}
              onRemoveHandle={data.removeContactHandle}
            />
          </AccountSection>
          <AccountSection id="committee" title={<Trans>Buying committee</Trans>}>
            {archived ? null : (
              <CommitteeSearch
                account={account}
                contacts={contacts}
                bots={actions.bots}
                connectors={committeeSources.connectors}
                onConnect={committeeSources.connect}
                lgpd={committeeSources.lgpd}
                onAsk={async (botId, text, agentContext) => {
                  await actions.ask(botId, text, agentContext);
                  navigate(`/app/${botId}`);
                }}
              />
            )}
            <AccountCommittee contacts={contacts} onDecide={data.decideContact} />
          </AccountSection>
          <AccountSection
            id="interactions"
            title={<Trans>Interactions</Trans>}
            count={interactions.length || undefined}
          >
            <AccountInteractions
              accountId={account.id}
              interactions={interactions}
              contacts={contacts}
              archived={archived}
              onCreate={createInteraction}
              onFlip={flipInteraction}
              gmail={gmail}
            />
          </AccountSection>
          <AccountSection
            id="notes"
            title={<Trans>Notes</Trans>}
            count={accountNotes.notes.length || undefined}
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
          <AccountSection id="sequence" title={<Trans>Sequence</Trans>}>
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
          <AccountSection id="location" title={<Trans>Location</Trans>}>
            <AccountLocationSection
              location={account.location}
              legalIdentifier={account.legalIdentifier}
              onSave={setLocation}
              onLookup={lookupLocation}
              onCompleteFromRegistry={() => refreshRegistry(undefined)}
            />
          </AccountSection>
          <AccountSection id="registry" title={<Trans>Federal Revenue</Trans>}>
            <AccountRegistry
              legalIdentifier={account.legalIdentifier}
              registry={account.registry}
              onRefresh={refreshRegistry}
              onClear={clearRegistry}
            />
          </AccountSection>
        </>
      ) : null}
    </div>
  );
}
