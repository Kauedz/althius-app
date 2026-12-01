import type { Account, AssignableAccountStage, Contact } from "@althius/contracts";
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
import { useCallback, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { FirstVisitTip } from "../../components/FirstVisitTip";
import { EmptyState, ToolbarSearch } from "../../components/list-toolbar";
import { DescobertaPage, decodeDescobertaUrlFilters } from "../../features/descoberta";
import type { ContactOrder } from "../../lib/accounts/contacts";
import { searchContacts, sortContacts } from "../../lib/accounts/contacts";
import { accountsToCsv, contactsToCsv, downloadCsv } from "../../lib/accounts/csv";
import type { AccountFilters, AccountOrder } from "../../lib/accounts/filters";
import {
  filterAccounts,
  NO_FILTERS,
  readFilters,
  sortAccounts,
  writeFilters,
} from "../../lib/accounts/filters";
import { searchAccounts } from "../../lib/accounts/search";
import { useAccounts } from "../../lib/accounts/use-accounts";
import { useWorkspaceOwnership } from "../../lib/accounts/use-ownership";
import type { ColumnFilters } from "../../lib/column-filters";
import { filterByColumns, filteredColumns, withColumnFilter } from "../../lib/column-filters";
import { useCopyText } from "../../lib/copy-text";
import { useCrm } from "../../lib/crm/use-crm";
import { AGENDA_ENABLED, INBOX_ENABLED } from "../../lib/features";
import { canTransferAccount } from "./account-parts";
import { AccountsBoard } from "./accounts-board";
import type { AccountColumn } from "./accounts-table";
import { AccountsTable, useAccountColumns } from "./accounts-table";
import { ContactsTable, useContactColumns } from "./contacts-table";
import { CrmImportDialog } from "./crm-import-dialog";
import { CrmSendMenu } from "./crm-send-menu";
import { DeleteContactsDialog } from "./delete-contacts-dialog";
import { EditContactDialog } from "./edit-contact-dialog";
import { FilterChips, FiltersMenu } from "./filters-menu";
import { ImportDialog } from "./import-dialog";
import { NewAccountDialog } from "./new-account-dialog";
import { NewContactDialog } from "./new-contact-dialog";
import { SelectionBar } from "./selection-bar";

type Tab = "accounts" | "contacts" | "discovery";
type View = "table" | "kanban";
type AccountScope = "all" | "mine" | "hot";

/** Contas e Contatos: the workspace's accounts as a table or a Kanban, and its contacts. */
export function AccountsPage() {
  const [params] = useSearchParams();
  const tabParam = params.get("tab");
  if (AGENDA_ENABLED && tabParam === "agenda") {
    return <Navigate to="/app/hub?tab=agenda" replace />;
  }
  if (INBOX_ENABLED && tabParam === "inbox") {
    return <Navigate to="/app/hub?tab=inbox" replace />;
  }
  return <AccountsPageContent />;
}

function AccountsPageContent() {
  const { t } = useLingui();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get("tab");
  const tab: Tab =
    tabParam === "contacts" ? "contacts" : tabParam === "accounts" ? "accounts" : "discovery";
  const navigate = useNavigate();
  const [showArchived, setShowArchived] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const archivedView = tab === "accounts" && showArchived;
  const data = useAccounts({ archived: archivedView });
  const dataRef = useRef(data);
  dataRef.current = data;
  const { me, members } = useWorkspaceOwnership();
  const [scope, setScope] = useState<AccountScope>("all");
  const view: View = params.get("view") === "kanban" ? "kanban" : "table";
  const { filters, order } = useMemo(() => readFilters(params), [params]);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState<"accounts" | "contacts" | null>(null);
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

  const handleMove = useCallback(
    (id: string, stage: AssignableAccountStage) => dataRef.current.moveAccount(id, stage),
    [],
  );
  const handleWin = useCallback(
    (id: string, won: boolean) => dataRef.current.winAccount(id, won),
    [],
  );
  const handleTransfer = useCallback(
    (id: string, assignedUserId: string) => dataRef.current.transferAccount(id, assignedUserId),
    [],
  );
  const handleArchive = useCallback((account: Account) => {
    void dataRef.current.archiveAccount(account.id);
  }, []);
  const handleRestore = useCallback((account: Account) => {
    void dataRef.current.restoreAccount(account.id);
  }, []);
  const handleCanTransfer = useCallback(
    (account: Account) => canTransferAccount(account, me),
    [me],
  );
  const handleAccountColumnFilterChange = useCallback(
    (column: AccountColumn, ticked: Set<string> | null) =>
      setAccountColumnFilters((current) => withColumnFilter(current, column, ticked)),
    [],
  );
  const tableFilters = useMemo(
    () => ({
      all: data.accounts,
      ticked: accountColumnFilters,
      onChange: handleAccountColumnFilterChange,
    }),
    [data.accounts, accountColumnFilters, handleAccountColumnFilterChange],
  );
  const tableSelection = useMemo(() => ({ ids: picked, onChange: setPicked }), [picked]);

  const { mineCount, hotCount, shown } = useMemo(() => {
    if (tab !== "accounts") {
      return { mineCount: 0, hotCount: 0, shown: [] as Account[] };
    }
    const mine = me?.userId
      ? data.accounts.filter((account) => account.assignedUserId === me.userId).length
      : 0;
    const hot = data.accounts.filter((account) => account.hotSignals > 0).length;
    const scoped =
      scope === "mine" && me?.userId
        ? data.accounts.filter((account) => account.assignedUserId === me.userId)
        : scope === "hot"
          ? data.accounts.filter((account) => account.hotSignals > 0)
          : data.accounts;
    const list = filterByColumns(
      sortAccounts(filterAccounts(searchAccounts(scoped, query), filters), order),
      accountColumnFilters,
      accountColumns,
    );
    return { mineCount: mine, hotCount: hot, shown: list };
  }, [
    tab,
    data.accounts,
    me?.userId,
    scope,
    query,
    filters,
    order,
    accountColumnFilters,
    accountColumns,
  ]);

  const total = data.accounts.length;
  const narrowed = shown.length !== total;
  const countLabel = narrowed
    ? t`${shown.length} of ${total} accounts`
    : total === 1
      ? t`${total} account`
      : t`${total} accounts`;

  const shownContacts = useMemo(() => {
    if (tab !== "contacts") return [] as Contact[];
    return filterByColumns(
      sortContacts(searchContacts(data.contacts, contactQuery), contactOrder),
      contactFilters,
      contactColumns,
    );
  }, [tab, data.contacts, contactQuery, contactOrder, contactFilters, contactColumns]);

  const contactsNarrowed = shownContacts.length !== data.contacts.length;
  const contactCountLabel = contactsNarrowed
    ? t`${shownContacts.length} of ${data.contacts.length} contacts`
    : data.contacts.length === 1
      ? t`${data.contacts.length} contact`
      : t`${data.contacts.length} contacts`;
  const pickedList = useMemo(
    () =>
      tab === "contacts" ? shownContacts.filter((contact) => pickedContacts.has(contact.id)) : [],
    [tab, shownContacts, pickedContacts],
  );
  const pickedEmails = useMemo(
    () => [...new Set(pickedList.flatMap((contact) => (contact.email ? [contact.email] : [])))],
    [pickedList],
  );
  const [emailsCopied, copyEmails] = useCopyText();
  const loaded = !data.loading;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-6 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={tab}
          onValueChange={(next) => setParam("tab", next === "discovery" ? null : next)}
        >
          <TabsList variant="line">
            <TabsTrigger value="discovery">
              <Trans>Descobrir</Trans>
            </TabsTrigger>
            <TabsTrigger value="accounts">
              <Trans>My accounts</Trans>
            </TabsTrigger>
            <TabsTrigger value="contacts">
              <Trans>Contatos</Trans>
            </TabsTrigger>
          </TabsList>
        </Tabs>
        {tab === "accounts" ? (
          <Button onClick={() => setCreating("accounts")}>
            <Trans>New account</Trans>
          </Button>
        ) : tab === "discovery" ? null : (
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
            onMove={(id, stage) => {
              void handleMove(id, stage).catch(() => {});
            }}
            onWin={(id, won) => {
              void handleWin(id, won).catch(() => {});
            }}
          />
        ) : (
          <div className="min-h-0 overflow-auto [&_[data-slot=table-container]]:overflow-visible">
            <AccountsTable
              accounts={shown}
              filters={tableFilters}
              members={members}
              canTransfer={handleCanTransfer}
              {...(archivedView
                ? { onRestore: handleRestore }
                : {
                    selection: tableSelection,
                    onArchive: handleArchive,
                    onMove: handleMove,
                    onWin: handleWin,
                    onTransfer: handleTransfer,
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
          <div className="min-h-0 overflow-x-hidden overflow-y-auto [&_[data-slot=table-container]]:overflow-visible">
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
        <FirstVisitTip id="discovery">
          <Trans>
            Search the base and add the companies that fit to your accounts. Credits are only spent
            when you approve in the chat.
          </Trans>
        </FirstVisitTip>
      ) : null}

      {tab === "discovery" ? (
        <div className="rk-scroll flex min-h-0 flex-1 flex-col overflow-y-auto lg:overflow-hidden">
          <DescobertaPage
            key={params.get("f") ?? "default"}
            initialFilters={decodeDescobertaUrlFilters(params.get("f"))}
            initialSubTab={
              params.get("subtab") === "dashboard" ||
              params.get("subtab") === "mapa" ||
              params.get("subtab") === "pessoas"
                ? (params.get("subtab") as "dashboard" | "mapa" | "pessoas")
                : "empresas"
            }
            onOpenAccount={(id) => navigate(`/app/contas/${id}`)}
            onOpenBot={(id) => navigate(`/app/${id}`)}
            initialCnaes={params.getAll("cnae").filter((code) => /^\d{2,7}$/.test(code))}
            initialState={params.get("state")?.match(/^[A-Z]{2}$/)?.[0]}
            initialQuery={params.get("q") ?? undefined}
          />
        </div>
      ) : null}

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
