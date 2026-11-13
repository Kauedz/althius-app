import {
  Badge,
  Button,
  buttonVariants,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { PageLoading } from "../components/PageLoading";
import { formatBrl } from "../lib/money";
import { useSpaceQueries } from "../lib/query";
import { rpc } from "../lib/rpc";
import { AdminAccess } from "./AdminAccess";
import { AdminCompanies } from "./AdminCompanies";
import { AdminCostSettings } from "./AdminCostSettings";
import { AdminCredits } from "./AdminCredits";
import { WindowChrome } from "./WindowChrome";

/**
 * One paid service of the product, by its own name: whether its key is saved, what it cost this month across clients, and
 * a way to save, replace or remove the key. A saved key is never shown again.
 */
function ServiceCard({
  name,
  active,
  spent,
  onSave,
  onRemove,
}: {
  name: string;
  active: boolean;
  /** What the service cost this credit month across the clients listed, in reais. */
  spent: number | undefined;
  onSave: (token: string) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const { t, i18n } = useLingui();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const showForm = !active || replacing;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !token.trim()) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSave(token.trim());
      setToken("");
      setReplacing(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onRemove();
      setRemoving(false);
      setReplacing(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label={name}
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-medium">{name}</h2>
        <Badge variant={active ? "secondary" : "outline"}>
          {active ? <Trans>Active</Trans> : <Trans>Not set</Trans>}
        </Badge>
      </div>
      {spent !== undefined ? (
        <p className="text-sm text-muted-foreground tabular-nums">
          {t`${formatBrl(spent, i18n.locale)} this month`}
        </p>
      ) : null}
      {active && !replacing ? (
        removing ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">
              <Trans>Remove this key?</Trans>
            </span>
            <Button variant="destructive" disabled={busy} onClick={() => void remove()}>
              <Trans>Remove</Trans>
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setRemoving(false)}>
              <Trans>Cancel</Trans>
            </Button>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setReplacing(true)}>
              <Trans>Replace</Trans>
            </Button>
            <Button variant="ghost" onClick={() => setRemoving(true)}>
              <Trans>Remove</Trans>
            </Button>
          </div>
        )
      ) : null}
      {showForm ? (
        <form onSubmit={save} className="flex flex-col gap-3">
          <Input
            type="password"
            autoComplete="off"
            aria-label={t`Key for ${name}`}
            placeholder={t`Key`}
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy || !token.trim()}>
              <Trans>Save</Trans>
            </Button>
            {replacing ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setReplacing(false);
                  setToken("");
                  setFailed(false);
                }}
              >
                <Trans>Cancel</Trans>
              </Button>
            ) : null}
          </div>
        </form>
      ) : null}
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {showForm ? (
            <Trans>Could not verify this key</Trans>
          ) : (
            <Trans>Could not remove this key</Trans>
          )}
        </p>
      ) : null}
    </section>
  );
}

/** Where the operator keeps the paid services behind the product's own data, its clients, and who may come in. */
export function AdminIntelligencePage() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const me = useQuery(queries.me.queryOptions());
  const setup = useQuery(queries.enrichmentSetup.get.queryOptions());
  const credits = useQuery(queries.creditsAdmin.list.queryOptions());

  if (me.isPending || setup.isPending) return <PageLoading />;
  if (!me.data?.isAdmin) return <Navigate to="/app" replace />;

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: queries.enrichmentSetup.get.key() });
  // What each service cost this month, summed over the clients listed.
  const spent = (provider: "kipflow" | "treg" | "apify") =>
    credits.data
      ? credits.data.organizations.reduce((sum, row) => sum + row.cost[provider], 0)
      : undefined;

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden bg-background text-foreground">
      <WindowChrome />
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <Link
          to="/app"
          className={buttonVariants({ variant: "ghost", size: "icon" })}
          aria-label={t`Back`}
        >
          <ChevronLeft />
        </Link>
        <h1 className="flex-1 font-medium">
          <Trans>Operator</Trans>
        </h1>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Tabs defaultValue="clients" className="mx-auto w-full max-w-3xl gap-6 px-4 py-6">
          <TabsList variant="line">
            <TabsTrigger value="clients">
              <Trans>Clients</Trans>
            </TabsTrigger>
            <TabsTrigger value="access">
              <Trans>Access</Trans>
            </TabsTrigger>
            <TabsTrigger value="services">
              <Trans>Services</Trans>
            </TabsTrigger>
          </TabsList>
          <TabsContent value="clients" className="flex flex-col gap-8">
            <AdminCompanies />
            <AdminCredits />
          </TabsContent>
          <TabsContent value="access" className="flex flex-col gap-8">
            <AdminAccess />
          </TabsContent>
          <TabsContent value="services" className="flex flex-col gap-4">
            <ServiceCard
              name="Treg.to"
              active={Boolean(setup.data?.configured)}
              spent={spent("treg")}
              onSave={async (token) => {
                await rpc.enrichmentSetup.save({ token });
                await refresh();
              }}
              onRemove={async () => {
                await rpc.enrichmentSetup.remove();
                await refresh();
              }}
            />
            <ServiceCard
              name="Apify"
              active={Boolean(setup.data?.secondConfigured)}
              spent={spent("apify")}
              onSave={async (token) => {
                await rpc.enrichmentSetup.saveSecond({ token });
                await refresh();
              }}
              onRemove={async () => {
                await rpc.enrichmentSetup.removeSecond();
                await refresh();
              }}
            />
            <ServiceCard
              name="Kipflow"
              active={Boolean(setup.data?.companyDataConfigured)}
              spent={spent("kipflow")}
              onSave={async (token) => {
                await rpc.enrichmentSetup.saveCompanyData({ token });
                await refresh();
              }}
              onRemove={async () => {
                await rpc.enrichmentSetup.removeCompanyData();
                await refresh();
              }}
            />
            <AdminCostSettings />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
