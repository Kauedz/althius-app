import { Button, buttonVariants, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { PageLoading } from "../components/PageLoading";
import { useSpaceQueries } from "../lib/query";
import { rpc } from "../lib/rpc";
import { AdminAccess } from "./AdminAccess";
import { AdminCompanies } from "./AdminCompanies";
import { AdminCredits } from "./AdminCredits";
import { WindowChrome } from "./WindowChrome";

/** One saved key: its state, a field to set it, and what happens when the service does not accept it. Never shown again. */
function KeySection({
  title,
  description,
  active,
  onSave,
}: {
  title: string;
  description?: ReactNode;
  active: boolean;
  onSave: (token: string) => Promise<void>;
}) {
  const { t } = useLingui();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !token.trim()) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSave(token.trim());
      setToken("");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-3 px-4 pt-6 pb-8">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-medium">{title}</h2>
        <span className="text-sm text-muted-foreground">
          {active ? <Trans>Active</Trans> : <Trans>Not set</Trans>}
        </span>
      </div>
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      <form onSubmit={save} className="flex flex-col gap-3">
        <Input
          type="password"
          autoComplete="off"
          aria-label={t`Key`}
          placeholder={t`Key`}
          value={token}
          onChange={(event) => setToken(event.target.value)}
        />
        {failed ? (
          <p role="alert" className="text-sm text-destructive">
            <Trans>Could not verify this key</Trans>
          </p>
        ) : null}
        <Button type="submit" disabled={busy || !token.trim()} className="self-start">
          <Trans>Save</Trans>
        </Button>
      </form>
    </section>
  );
}

/** Where an admin sets the keys behind the product's own data lookups. Each is saved, never shown again. */
export function AdminIntelligencePage() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const me = useQuery(queries.me.queryOptions());
  const setup = useQuery(queries.enrichmentSetup.get.queryOptions());

  if (me.isPending || setup.isPending) return <PageLoading />;
  if (!me.data?.isAdmin) return <Navigate to="/app" replace />;

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: queries.enrichmentSetup.get.key() });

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
        <KeySection
          title={t`Data key`}
          description={
            <Trans>
              The key behind the product's searches and lookups. It is saved once and never shown
              again.
            </Trans>
          }
          active={Boolean(setup.data?.configured)}
          onSave={async (token) => {
            await rpc.enrichmentSetup.save({ token });
            await refresh();
          }}
        />
        <KeySection
          title={t`Second data key`}
          active={Boolean(setup.data?.secondConfigured)}
          onSave={async (token) => {
            await rpc.enrichmentSetup.saveSecond({ token });
            await refresh();
          }}
        />
        <AdminCompanies />
        <AdminAccess />
        <AdminCredits />
      </main>
    </div>
  );
}
