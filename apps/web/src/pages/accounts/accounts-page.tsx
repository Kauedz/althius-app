import { Trans, useLingui } from "@lingui/react/macro";
import {
  Button,
  Input,
  Tabs,
  TabsList,
  TabsTrigger,
  ToggleGroup,
  ToggleGroupItem,
} from "@rakazo/ui-web";
import { Search } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { searchAccounts } from "../../lib/accounts/search";
import { useAccounts } from "../../lib/accounts/use-accounts";
import { AccountsBoard } from "./accounts-board";
import { AccountsTable } from "./accounts-table";
import { ContactsTable } from "./contacts-table";
import { NewAccountDialog } from "./new-account-dialog";
import { NewContactDialog } from "./new-contact-dialog";

type Tab = "accounts" | "contacts";
type View = "table" | "kanban";

/** Contas e Contatos: the workspace's accounts as a table or a Kanban, and its contacts. */
export function AccountsPage() {
  const { t } = useLingui();
  const data = useAccounts();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("tab") === "contacts" ? "contacts" : "accounts";
  const view: View = params.get("view") === "kanban" ? "kanban" : "table";
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState<Tab | null>(null);

  function setParam(key: "tab" | "view", value: string | null) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  const shown = searchAccounts(data.accounts, query);
  const loaded = !data.loading;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-6 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={tab}
          onValueChange={(next) => setParam("tab", next === "contacts" ? "contacts" : null)}
        >
          <TabsList variant="line">
            <TabsTrigger value="accounts">
              <Trans>Accounts</Trans>
            </TabsTrigger>
            <TabsTrigger value="contacts">
              <Trans>Contacts</Trans>
            </TabsTrigger>
          </TabsList>
        </Tabs>
        {tab === "accounts" ? (
          <Button onClick={() => setCreating("accounts")}>
            <Trans>New account</Trans>
          </Button>
        ) : (
          <Button disabled={data.accounts.length === 0} onClick={() => setCreating("contacts")}>
            <Trans>New contact</Trans>
          </Button>
        )}
      </div>

      {tab === "accounts" ? (
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full max-w-xs">
            <Search
              size={16}
              strokeWidth={1.8}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-label={t`Search accounts`}
              placeholder={t`Search`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="pl-8"
            />
          </div>
          <ToggleGroup
            aria-label={t`View`}
            value={[view]}
            onValueChange={([next]) => setParam("view", next === "kanban" ? "kanban" : null)}
            className="ml-auto rounded-lg bg-muted p-1"
          >
            <ToggleGroupItem value="table" className="text-[13px] aria-pressed:bg-background">
              <Trans>Table</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem value="kanban" className="text-[13px] aria-pressed:bg-background">
              <Trans>Kanban</Trans>
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      ) : null}

      {data.error && data.accounts.length === 0 ? (
        <p role="alert" className="text-sm text-destructive">
          <Trans>Couldn't load. Try again.</Trans>
        </p>
      ) : null}

      {tab === "accounts" && loaded && !data.error ? (
        data.accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <Trans>No accounts yet</Trans>
          </p>
        ) : shown.length === 0 ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">
              <Trans>No accounts match</Trans>
            </p>
            <Button variant="outline" onClick={() => setQuery("")}>
              <Trans>Clear search</Trans>
            </Button>
          </div>
        ) : view === "kanban" ? (
          <AccountsBoard
            accounts={shown}
            onMove={(id, stage) => void data.moveAccount(id, stage)}
          />
        ) : (
          <div className="min-h-0 overflow-auto">
            <AccountsTable accounts={shown} />
          </div>
        )
      ) : null}

      {tab === "contacts" && loaded && !data.error ? (
        data.contacts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <Trans>No contacts yet</Trans>
          </p>
        ) : (
          <div className="min-h-0 overflow-auto">
            <ContactsTable contacts={data.contacts} />
          </div>
        )
      ) : null}

      <NewAccountDialog
        open={creating === "accounts"}
        onOpenChange={(open) => setCreating(open ? "accounts" : null)}
        onCreate={data.createAccount}
      />
      <NewContactDialog
        open={creating === "contacts"}
        onOpenChange={(open) => setCreating(open ? "contacts" : null)}
        accounts={data.accounts}
        onCreate={data.createContact}
      />
    </div>
  );
}
