import { Button, buttonVariants, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { PageLoading } from "../components/PageLoading";
import { useSpaceQueries } from "../lib/query";
import { rpc } from "../lib/rpc";
import { AdminAccess } from "./AdminAccess";
import { AdminCredits } from "./AdminCredits";
import { WindowChrome } from "./WindowChrome";

/** Where an admin sets the key behind the product's own data lookups. It is saved, never shown again. */
export function AdminIntelligencePage() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const me = useQuery(queries.me.queryOptions());
  const setup = useQuery(queries.enrichmentSetup.get.queryOptions());
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  if (me.isPending || setup.isPending) return <PageLoading />;
  if (!me.data?.isAdmin) return <Navigate to="/app" replace />;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !token.trim()) return;
    setBusy(true);
    setFailed(false);
    try {
      await rpc.enrichmentSetup.save({ token: token.trim() });
      setToken("");
      await queryClient.invalidateQueries({ queryKey: queries.enrichmentSetup.get.key() });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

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
          <Trans>Intelligence</Trans>
        </h1>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <form onSubmit={save} className="mx-auto flex max-w-md flex-col gap-3 px-4 py-6">
          {setup.data?.configured ? (
            <p className="text-sm text-muted-foreground">
              <Trans>Active</Trans>
            </p>
          ) : null}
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
        <AdminAccess />
        <AdminCredits />
      </main>
    </div>
  );
}
