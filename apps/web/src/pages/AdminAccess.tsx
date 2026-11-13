import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useSpaceQueries } from "../lib/query";
import { rpc } from "../lib/rpc";

/** Who may create an account: emails and @domains an admin keeps here, on top of the server's own list. */
export function AdminAccess() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const list = useQuery(queries.signupAccess.list.queryOptions());
  const waiting = useQuery(queries.signupAccess.waitlist.queryOptions());
  const [entry, setEntry] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await action();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queries.signupAccess.list.key() }),
        queryClient.invalidateQueries({ queryKey: queries.signupAccess.waitlist.key() }),
      ]);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const value = entry.trim();
    if (!value) return;
    void run(async () => {
      await rpc.signupAccess.add({ entry: value });
      setEntry("");
    });
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium">
        <Trans>Who can sign up</Trans>
      </h2>
      <p className="text-sm text-muted-foreground">
        <Trans>Add an e-mail or a whole @domain before the person creates an account.</Trans>
      </p>
      <form onSubmit={add} className="flex items-center gap-2">
        <Input
          type="text"
          inputMode="email"
          autoCapitalize="none"
          aria-label={t`Email or @domain`}
          placeholder="name@company.com, @company.com"
          value={entry}
          onChange={(event) => setEntry(event.target.value)}
        />
        <Button type="submit" size="sm" variant="secondary" disabled={busy || !entry.trim()}>
          <Trans>Add</Trans>
        </Button>
      </form>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          <Trans>Could not save</Trans>
        </p>
      ) : null}
      <ul className="flex flex-col gap-1">
        {(list.data?.entries ?? []).map((item) => (
          <li key={item} className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{item}</span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              aria-label={t`Remove ${item}`}
              onClick={() => void run(() => rpc.signupAccess.remove({ entry: item }))}
            >
              <Trans>Remove</Trans>
            </Button>
          </li>
        ))}
      </ul>
      {(waiting.data?.entries ?? []).length > 0 ? (
        <>
          <h2 className="mt-4 font-medium">
            <Trans>Waiting list</Trans>
          </h2>
          <ul className="flex flex-col gap-1">
            {(waiting.data?.entries ?? []).map((item) => (
              <li key={item.email} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">{item.email}</span>
                <span className="flex shrink-0 gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    aria-label={t`Approve ${item.email}`}
                    onClick={() => void run(() => rpc.signupAccess.approve({ email: item.email }))}
                  >
                    <Trans>Approve</Trans>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={t`Dismiss ${item.email}`}
                    onClick={() => void run(() => rpc.signupAccess.dismiss({ email: item.email }))}
                  >
                    <Trans>Dismiss</Trans>
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
