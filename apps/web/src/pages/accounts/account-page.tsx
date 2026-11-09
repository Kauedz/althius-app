import type { AccountDetail } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ChevronLeft } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  useAccount,
  useAccountActions,
  useAccountInteractions,
  useAccountSignals,
  useAccounts,
} from "../../lib/accounts/use-accounts";
import { useCommitteeSources } from "../../lib/accounts/use-committee-sources";
import { useSequences } from "../../lib/sequences/use-sequences";
import { SequenceCard } from "../sequences/sequence-card";
import { AccountActions } from "./account-actions";
import { AccountCommittee } from "./account-committee";
import { AccountContacts } from "./account-contacts";
import { AccountInteractions } from "./account-interactions";
import { AccountLocationSection } from "./account-location";
import { CompanyMark, FitLabel, HeatBadge, HeatReasons } from "./account-parts";
import { AccountRegistry } from "./account-registry";
import { AccountSection, NotFound, SectionEmpty } from "./account-section";
import { AccountSignals } from "./account-signals";
import { CommitteeSearch } from "./committee-search";

const LIST_PATH = "/app/contas";

function Header({ account }: { account: AccountDetail }) {
  const { t } = useLingui();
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
          {account.domain ? (
            <a
              href={`https://${account.domain}`}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-3 hover:text-foreground"
            >
              {account.domain}
            </a>
          ) : null}
          {account.segment ? <span>{account.segment}</span> : null}
          <HeatBadge fit={account.fit} hotSignals={account.hotSignals} />
          <FitLabel fit={account.fit} />
        </div>
        <HeatReasons fit={account.fit} hotSignals={account.hotSignals} />
        {account.createdByName ? (
          <p className="text-xs text-muted-foreground">{t`Created by ${account.createdByName}`}</p>
        ) : null}
      </div>
    </header>
  );
}

/** One account of the workspace, on a single scroll. Sections are added below the header. */
export function AccountPage({ accountId }: { accountId: string }) {
  const {
    account,
    loading,
    notFound,
    refreshRegistry,
    clearRegistry,
    setLocation,
    lookupLocation,
  } = useAccount(accountId);
  const data = useAccounts();
  const { signals } = useAccountSignals(accountId);
  const { interactions, createInteraction } = useAccountInteractions(accountId);
  const contacts = data.contacts.filter((contact) => contact.accountId === accountId);
  const location = useLocation();
  const navigate = useNavigate();
  const actions = useAccountActions(accountId);
  const committeeSources = useCommitteeSources();
  const { sequences, act: actOnSequence } = useSequences({ accountId });
  const from = (location.state as { from?: string } | null)?.from ?? LIST_PATH;
  const archived = Boolean(account?.archivedAt);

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
          <Header account={account} />
          <AccountActions
            account={account}
            contacts={contacts.filter((contact) => contact.committeeStatus !== "suggested")}
            signals={signals}
            bots={actions.bots}
            hasSequence={sequences.some((sequence) => sequence.status !== "ended")}
            onAsk={async (botId, text) => {
              await actions.ask(botId, text);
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
            count={contacts.length || undefined}
          >
            <AccountContacts
              account={account}
              contacts={contacts.filter((contact) => contact.committeeStatus !== "suggested")}
              onCreate={data.createContact}
              onUpdate={data.updateContact}
            />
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
            />
          </AccountSection>
          <AccountSection id="sequence" title={<Trans>Sequence</Trans>}>
            {sequences.length === 0 ? (
              <SectionEmpty>
                <Trans>No sequence</Trans>
              </SectionEmpty>
            ) : (
              sequences.map((sequence) => (
                <SequenceCard key={sequence.id} sequence={sequence} onAction={actOnSequence} />
              ))
            )}
          </AccountSection>
          <AccountSection id="committee" title={<Trans>Buying committee</Trans>}>
            {archived ? null : (
              <CommitteeSearch
                account={account}
                contacts={contacts}
                bots={actions.bots}
                connectors={committeeSources.connectors}
                lgpd={committeeSources.lgpd}
                onAsk={async (botId, text) => {
                  await actions.ask(botId, text);
                  navigate(`/app/${botId}`);
                }}
              />
            )}
            <AccountCommittee contacts={contacts} onDecide={data.decideContact} />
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
