import type { Contact } from "@althius/contracts";
import {
  Button,
  NativeSelect,
  NativeSelectOption,
  Tabs,
  TabsList,
  TabsTrigger,
  ToggleGroup,
  ToggleGroupItem,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Archive, Building2, Download, Flame, SearchX, Upload, UsersRound } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { EmptyState, ToolbarSearch } from "../../components/list-toolbar";
import { type ContactOrder, searchContacts, sortContacts } from "../../lib/accounts/contacts";
import { accountsToCsv, contactsToCsv, downloadCsv } from "../../lib/accounts/csv";
import {
  type AccountFilters,
  type AccountOrder,
  filterAccounts,
  NO_FILTERS,
  readFilters,
  sortAccounts,
  writeFilters,
} from "../../lib/accounts/filters";
import { searchAccounts } from "../../lib/accounts/search";
import { useAccounts } from "../../lib/accounts/use-accounts";
import { useWorkspaceOwnership } from "../../lib/accounts/use-ownership";
import {
  type ColumnFilters,
  filterByColumns,
  filteredColumns,
  withColumnFilter,
} from "../../lib/column-filters";
import { useCopyText } from "../../lib/copy-text";
import { useCrm } from "../../lib/crm/use-crm";
import { useAddCandidate } from "../../lib/discovery/use-discovery";
import { AGENDA_ENABLED, INBOX_ENABLED } from "../../lib/features";
import { canTransferAccount } from "./account-parts";
import { AccountsBoard } from "./accounts-board";
import { AccountsTable, useAccountColumns } from "./accounts-table";
import { AgendaTab } from "./agenda-tab";
import { ContactsTable, useContactColumns } from "./contacts-table";
import { CrmImportDialog } from "./crm-import-dialog";
import { CrmSendMenu } from "./crm-send-menu";
import { DeleteContactsDialog } from "./delete-contacts-dialog";
import { DiscoveryTab } from "./discovery-tab";
import { EditContactDialog } from "./edit-contact-dialog";
import { FilterChips, FiltersMenu } from "./filters-menu";
import { ImportDialog } from "./import-dialog";
import { WorkspaceInteractionsInbox } from "./interactions-inbox";
import { NewAccountDialog } from "./new-account-dialog";
import { NewCandidateDialog } from "./new-candidate-dialog";
import { NewContactDialog } from "./new-contact-dialog";
import { SelectionBar } from "./selection-bar";

type Tab = "accounts" | "contacts" | "inbox" | "discovery" | "agenda";
type View = "table" | "kanban";
type AccountScope = "all" | "mine" | "hot";

/** Contas e Contatos: the workspace's accounts as a table or a Kanban, and its contacts. */
export function AccountsPage() {
  const { t } = useLingui();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get("tab");
  const tab: Tab =
    tabParam === "contacts"
      ? "contacts"
      : INBOX_ENABLED && tabParam === "inbox"
        ? "inbox"
        : tabParam === "discovery"
          ? "discovery"
          : AGENDA_ENABLED && tabParam === "agenda"
            ? "agenda"
            : "accounts";
  const navigate = useNavigate();
  const addCandidate = useAddCandidate();
  const [agendaCreateTrigger, setAgendaCreateTrigger] = useState(0);
  const [showArchived, setShowArchived] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const archivedView = tab === "accounts" && showArchived;
  const data = useAccounts({ archived: archivedView });
  const { me, members } = useWorkspaceOwnership();
  const [scope, setScope] = useState<AccountScope>("all");
  const view: View = params.get("view") === "kanban" ? "kanban" : "table";
  const { filters, order } = readFilters(params);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState<"accounts" | "contacts" | null>(null);
  const [proposing, setProposing] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [importing, setImporting] = useState(false);
  const [importingFromCrm, setImportingFromCrm] = useState(false);
  const crm = useCrm();
  const [contactQuery, setContactQuery] = useState("");
  const [contactOrder, setContactOrder] = useState<ContactOrder>("name");
  const [contactFilters, setContactFilters] = useState<ColumnFilters>({});
  const [pickedContacts, setPickedContacts] = useState<ReadonlySet<string>>(new Set());
  const [deleting, setDeleting] = useState<Contact[]>([]);
  const contactColumns = useContactColumns();
  const [accountColumnFilters, setAccountColumnFilters] = useState<ColumnFilters>({});
  const accountColumns = useAccountColumns();

  function setParam(key: "tab" | "view", value: string | null) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  function applyFilters(next: AccountFilters, nextOrder: AccountOrder = order) {
    setParams(writeFilters(params, next, nextOrder), { replace: true });
  }

  const mineCount = me?.userId
    ? data.accounts.filter((account) => account.assignedUserId === me.userId).length
    : 0;
  const hotCount = data.accounts.filter((account) => account.hotSignals > 0).length;
  const scoped =
    scope === "mine" && me?.userId
      ? data.accounts.filter((account) => account.assignedUserId === me.userId)
      : scope === "hot"
        ? data.accounts.filter((account) => account.hotSignals > 0)
        : data.accounts;
  const shown = filterByColumns(
    sortAccounts(filterAccounts(searchAccounts(scoped, query), filters), order),
    accountColumnFilters,
    accountColumns,
  );
  const total = data.accounts.length;
  const narrowed = shown.length !== total;
  const countLabel = narrowed
    ? t`${shown.length} of ${total} accounts`
    : total === 1
      ? t`${total} account`
      : t`${total} accounts`;
  const shownContacts = filterByColumns(
    sortContacts(searchContacts(data.contacts, contactQuery), contactOrder),
    contactFilters,
    contactColumns,
  );
  const contactsNarrowed = shownContacts.length !== data.contacts.length;
  const contactCountLabel = contactsNarrowed
    ? t`${shownContacts.length} of ${data.contacts.length} contacts`
    : data.contacts.length === 1
      ? t`${data.contacts.length} contact`
      : t`${data.contacts.length} contacts`;
  const pickedList = shownContacts.filter((contact) => pickedContacts.has(contact.id));
  const pickedEmails = [
    ...new Set(pickedList.flatMap((contact) => (contact.email ? [contact.email] : []))),
  ];
  const [emailsCopied, copyEmails] = useCopyText();
  const loaded = !data.loading;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-6 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={tab}
          onValueChange={(next) => setParam("tab", next === "accounts" ? null : next)}
        >
          <TabsList variant="line">
            <TabsTrigger value="accounts">
              <Trans>Accounts</Trans>
            </TabsTrigger>
            <TabsTrigger value="contacts">
              <Trans>Contacts</Trans>
            </TabsTrigger>
            {INBOX_ENABLED ? (
              <TabsTrigger value="inbox">
                <Trans>Inbox</Trans>
              </TabsTrigger>
            ) : null}
            <TabsTrigger value="discovery">
              <Trans>Discovery</Trans>
            </TabsTrigger>
            {AGENDA_ENABLED ? (
              <TabsTrigger value="agenda">
                <Trans>Agenda</Trans>
              </TabsTrigger>
            ) : null}
          </TabsList>
        </Tabs>
        {tab === "accounts" ? (
          <Button onClick={() => setCreating("accounts")}>
            <Trans>New account</Trans>
          </Button>
        ) : tab === "discovery" ? (
          <Button onClick={() => setProposing(true)}>
            <Trans>Add a company</Trans>
          </Button>
        ) : AGENDA_ENABLED && tab === "agenda" ? (
          <Button onClick={() => setAgendaCreateTrigger((n) => n + 1)}>
            <Trans>New calendar</Trans>
          </Button>
        ) : INBOX_ENABLED && tab === "inbox" ? null : (
          <Button disabled={data.accounts.length === 0} onClick={() => setCreating("contacts")}>
            <Trans>New contact</Trans>
          </Button>
        )}
      </div>

      {tab === "accounts" ? (
        <div data-slot="list-toolbar" className="flex flex-wrap items-center gap-2">
          <ToolbarSearch
            aria-label={t`Search accounts`}
            placeholder={t`Search`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {total > 0 ? (
            <span className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
              {countLabel}
            </span>
          ) : null}
          <FiltersMenu
            accounts={data.accounts}
            filters={filters}
            onChange={(next) => applyFilters(next)}
            onClear={() => applyFilters(NO_FILTERS)}
          />
          {filteredColumns(accountColumnFilters) > 0 ? (
            <Button
              variant="ghost"
              className="rounded-full"
              onClick={() => setAccountColumnFilters({})}
            >
              <Trans>Clear filters</Trans>
            </Button>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              className="h-9 rounded-full"
              aria-pressed={showArchived}
              onClick={() => setShowArchived((current) => !current)}
            >
              <Archive size={16} strokeWidth={1.8} aria-hidden="true" />
              <Trans>Archived</Trans>
            </Button>
            <Button
              variant="outline"
              className="h-9 rounded-full"
              onClick={() => setImporting(true)}
            >
              <Upload size={16} strokeWidth={1.8} aria-hidden="true" />
              <Trans>Import CSV</Trans>
            </Button>
            {crm.destinations.length > 0 ? (
              <Button
                variant="outline"
                className="h-9 rounded-full"
                onClick={() => setImportingFromCrm(true)}
              >
                <Upload size={16} strokeWidth={1.8} aria-hidden="true" />
                <Trans>Import from CRM</Trans>
              </Button>
            ) : null}
            {shown.length > 0 ? (
              <Button
                variant="outline"
                className="h-9 rounded-full"
                onClick={() =>
                  downloadCsv(
                    `accounts-${new Date().toISOString().slice(0, 10)}.csv`,
                    accountsToCsv(shown, data.contacts),
                  )
                }
              >
                <Download size={16} strokeWidth={1.8} aria-hidden="true" />
                <Trans>Export CSV</Trans>
              </Button>
            ) : null}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <NativeSelect
              aria-label={t`Sort by`}
              value={order}
              onChange={(event) => applyFilters(filters, event.target.value as AccountOrder)}
            >
              <NativeSelectOption value="priority">{t`Priority`}</NativeSelectOption>
              <NativeSelectOption value="last-signal">{t`Last signal`}</NativeSelectOption>
              <NativeSelectOption value="contacts">{t`Contacts`}</NativeSelectOption>
            </NativeSelect>
            <ToggleGroup
              aria-label={t`View`}
              value={[view]}
              onValueChange={([next]) => setParam("view", next === "kanban" ? "kanban" : null)}
              className="rounded-full border border-border/60 bg-muted/60 p-1"
            >
              <ToggleGroupItem
                value="table"
                className="rounded-full text-[13px] aria-pressed:bg-panel aria-pressed:shadow-sm"
              >
                <Trans>Table</Trans>
              </ToggleGroupItem>
              <ToggleGroupItem
                value="kanban"
                className="rounded-full text-[13px] aria-pressed:bg-panel aria-pressed:shadow-sm"
              >
                <Trans>Kanban</Trans>
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>
      ) : null}

      {tab === "contacts" ? (
        <div data-slot="list-toolbar" className="flex flex-wrap items-center gap-2">
          <ToolbarSearch
            aria-label={t`Search contacts`}
            placeholder={t`Search`}
            value={contactQuery}
            onChange={(event) => setContactQuery(event.target.value)}
          />
          {data.contacts.length > 0 ? (
            <span className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
              {contactCountLabel}
            </span>
          ) : null}
          {filteredColumns(contactFilters) > 0 ? (
            <Button variant="ghost" className="rounded-full" onClick={() => setContactFilters({})}>
              <Trans>Clear filters</Trans>
            </Button>
          ) : null}
          <Button variant="outline" className="h-9 rounded-full" onClick={() => setImporting(true)}>
            <Upload size={16} strokeWidth={1.8} aria-hidden="true" />
            <Trans>Import CSV</Trans>
          </Button>
          {shownContacts.length > 0 ? (
            <Button
              variant="outline"
              className="h-9 rounded-full"
              onClick={() =>
                downloadCsv(
                  `contacts-${new Date().toISOString().slice(0, 10)}.csv`,
                  contactsToCsv(shownContacts, data.accounts),
                )
              }
            >
              <Download size={16} strokeWidth={1.8} aria-hidden="true" />
              <Trans>Export CSV</Trans>
            </Button>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <NativeSelect
              aria-label={t`Sort by`}
              value={contactOrder}
              onChange={(event) => setContactOrder(event.target.value as ContactOrder)}
            >
              <NativeSelectOption value="name">{t`Name`}</NativeSelectOption>
              <NativeSelectOption value="company">{t`Company`}</NativeSelectOption>
              <NativeSelectOption value="role">{t`Role`}</NativeSelectOption>
            </NativeSelect>
          </div>
        </div>
      ) : null}

      {tab === "accounts" ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {data.accounts.length > 0 ? (
            <ToggleGroup
              aria-label={t`Account scope`}
              value={[scope]}
              onValueChange={([next]) => {
                if (next === "all" || next === "mine" || next === "hot") setScope(next);
              }}
              className="gap-1 bg-transparent p-0"
            >
              <ToggleGroupItem value="all" className="h-7 gap-1.5 rounded-full px-3 text-[13px]">
                <Trans>All</Trans>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {data.accounts.length}
                </span>
              </ToggleGroupItem>
              {me?.userId ? (
                <ToggleGroupItem value="mine" className="h-7 gap-1.5 rounded-full px-3 text-[13px]">
                  <Trans>My accounts</Trans>
                  <span className="text-xs text-muted-foreground tabular-nums">{mineCount}</span>
                </ToggleGroupItem>
              ) : null}
              <ToggleGroupItem value="hot" className="h-7 gap-1.5 rounded-full px-3 text-[13px]">
                <Flame size={13} strokeWidth={1.8} aria-hidden="true" />
                <Trans>Hot</Trans>
                <span className="text-xs text-muted-foreground tabular-nums">{hotCount}</span>
              </ToggleGroupItem>
            </ToggleGroup>
          ) : null}
          <FilterChips
            filters={filters}
            onChange={(next) => applyFilters(next)}
            onClear={() => applyFilters(NO_FILTERS)}
          />
        </div>
      ) : null}

      {data.error && data.accounts.length === 0 ? (
        <p role="alert" className="text-sm text-destructive">
          <Trans>Couldn't load. Try again.</Trans>
        </p>
      ) : null}

      {tab === "accounts" && loaded && !data.error ? (
        data.accounts.length === 0 ? (
          <EmptyState
            icon={<Building2 aria-hidden="true" />}
            title={<Trans>You have no accounts yet. Start with a search in Discovery.</Trans>}
            action={
              <Button onClick={() => setParam("tab", "discovery")}>
                <Trans>Find companies</Trans>
              </Button>
            }
          />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={<SearchX aria-hidden="true" />}
            title={<Trans>No accounts match</Trans>}
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setQuery("");
                  setScope("all");
                  setAccountColumnFilters({});
                  applyFilters(NO_FILTERS);
                }}
              >
                <Trans>Clear search and filters</Trans>
              </Button>
            }
          />
        ) : view === "kanban" && !archivedView ? (
          <AccountsBoard
            accounts={shown}
            onMove={(id, stage) => void data.moveAccount(id, stage)}
            onWin={(id, won) => void data.winAccount(id, won)}
          />
        ) : (
          <div className="min-h-0 overflow-auto [&_[data-slot=table-container]]:overflow-visible">
            <AccountsTable
              accounts={shown}
              filters={{
                all: data.accounts,
                ticked: accountColumnFilters,
                onChange: (column, ticked) =>
                  setAccountColumnFilters((current) => withColumnFilter(current, column, ticked)),
              }}
              members={members}
              canTransfer={(account) => canTransferAccount(account, me)}
              {...(archivedView
                ? { onRestore: (account) => void data.restoreAccount(account.id) }
                : {
                    selection: { ids: picked, onChange: setPicked },
                    onArchive: (account) => void data.archiveAccount(account.id),
                    onMove: (id, stage) => void data.moveAccount(id, stage),
                    onWin: (id, won) => void data.winAccount(id, won),
                    onTransfer: (id, assignedUserId) =>
                      void data.transferAccount(id, assignedUserId),
                  })}
            />
            {picked.size > 0 && !archivedView ? (
              <SelectionBar count={picked.size} onClear={() => setPicked(new Set())}>
                <CrmSendMenu accountIds={[...picked]} onSent={() => setPicked(new Set())} />
              </SelectionBar>
            ) : null}
          </div>
        )
      ) : null}

      {tab === "contacts" && loaded && !data.error ? (
        data.contacts.length === 0 ? (
          <EmptyState
            icon={<UsersRound aria-hidden="true" />}
            title={
              <Trans>
                You have no contacts yet. They appear when you build a company's committee.
              </Trans>
            }
          />
        ) : shownContacts.length === 0 ? (
          <EmptyState
            icon={<SearchX aria-hidden="true" />}
            title={<Trans>No contacts match</Trans>}
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setContactQuery("");
                  setContactFilters({});
                }}
              >
                <Trans>Clear search and filters</Trans>
              </Button>
            }
          />
        ) : (
          <div className="min-h-0 overflow-auto [&_[data-slot=table-container]]:overflow-visible">
            <ContactsTable
              contacts={shownContacts}
              onEdit={setEditingContact}
              onDelete={(contact) => setDeleting([contact])}
              selection={{ ids: pickedContacts, onChange: setPickedContacts }}
              filters={{
                all: data.contacts,
                ticked: contactFilters,
                onChange: (column, ticked) =>
                  setContactFilters((current) => withColumnFilter(current, column, ticked)),
              }}
            />
            {pickedList.length > 0 ? (
              <SelectionBar count={pickedList.length} onClear={() => setPickedContacts(new Set())}>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pickedEmails.length === 0}
                  onClick={() => copyEmails(pickedEmails.join(", "))}
                >
                  {emailsCopied ? <Trans>Copied</Trans> : <Trans>Copy e-mails</Trans>}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadCsv(
                      `contacts-${new Date().toISOString().slice(0, 10)}.csv`,
                      contactsToCsv(pickedList, data.accounts),
                    )
                  }
                >
                  <Trans>Export selected</Trans>
                </Button>
                <Button size="sm" variant="outline" onClick={() => setDeleting(pickedList)}>
                  <Trans>Delete</Trans>
                </Button>
              </SelectionBar>
            ) : null}
          </div>
        )
      ) : null}

      {tab === "discovery" ? (
        <div className="rk-scroll min-h-0 flex-1 overflow-y-auto pr-1">
          <DiscoveryTab
            onOpenAccount={(id) => navigate(`/app/contas/${id}`)}
            onOpenBot={(id) => navigate(`/app/${id}`)}
            initialSignal={params.get("signal") ?? undefined}
            initialCnaes={params.getAll("cnae").filter((code) => /^\d{7}$/.test(code))}
            initialState={params.get("state")?.match(/^[A-Z]{2}$/)?.[0]}
          />
        </div>
      ) : null}

      {INBOX_ENABLED && tab === "inbox" ? <WorkspaceInteractionsInbox /> : null}

      {AGENDA_ENABLED && tab === "agenda" ? (
        <AgendaTab createTrigger={agendaCreateTrigger} />
      ) : null}

      <NewCandidateDialog open={proposing} onOpenChange={setProposing} onAdd={addCandidate} />
      <NewAccountDialog
        open={creating === "accounts"}
        onOpenChange={(open) => setCreating(open ? "accounts" : null)}
        onCreate={data.createAccount}
      />
      <ImportDialog open={importing} onOpenChange={setImporting} onImport={data.importAccounts} />
      <CrmImportDialog
        open={importingFromCrm}
        onOpenChange={setImportingFromCrm}
        destinations={crm.destinations}
        onImport={crm.importFrom}
      />
      <NewContactDialog
        open={creating === "contacts"}
        onOpenChange={(open) => setCreating(open ? "contacts" : null)}
        accounts={data.accounts}
        onCreate={data.createContact}
      />
      <DeleteContactsDialog
        contacts={deleting}
        onConfirm={async (ids) => {
          await data.deleteContacts(ids);
          setPickedContacts((current) => new Set([...current].filter((id) => !ids.includes(id))));
        }}
        onClose={() => setDeleting([])}
      />
      <EditContactDialog
        contact={
          editingContact
            ? (data.contacts.find((entry) => entry.id === editingContact.id) ?? editingContact)
            : null
        }
        onSave={data.updateContact}
        onClose={() => setEditingContact(null)}
        onAddHandle={data.addContactHandle}
        onRemoveHandle={data.removeContactHandle}
      />
    </div>
  );
}
