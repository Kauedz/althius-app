import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { PageLoading } from "../components/PageLoading";
import { useSpaceQueries } from "../lib/query";
import { rpc } from "../lib/rpc";

/** A top-up at or above this asks to be confirmed, so a slipped zero is caught before it is given. */
const LARGE_TOP_UP = 1_000;

function MonthlyForm({
  organizationId,
  name,
  monthlyAllowance,
  busy,
  run,
}: {
  organizationId: string;
  name: string;
  monthlyAllowance: number;
  busy: boolean;
  run: (action: () => Promise<unknown>) => void;
}) {
  const { t } = useLingui();
  const [allowance, setAllowance] = useState(String(monthlyAllowance));

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = Number(allowance);
    if (!Number.isInteger(value) || value < 0) return;
    run(() => rpc.creditsAdmin.setAllowance({ organizationId, monthlyAllowance: value }));
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <Input
        type="number"
        inputMode="numeric"
        min={0}
        aria-label={t`Monthly credits for ${name}`}
        value={allowance}
        onChange={(event) => setAllowance(event.target.value)}
        className="max-w-32"
      />
      <Button type="submit" size="sm" variant="secondary" disabled={busy}>
        <Trans>Set monthly</Trans>
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={() =>
          run(() => rpc.creditsAdmin.setAllowance({ organizationId, monthlyAllowance: null }))
        }
      >
        <Trans>Use default</Trans>
      </Button>
    </form>
  );
}

function CreditsRow({
  row,
  onChanged,
}: {
  row: {
    organizationId: string;
    name: string;
    monthlyAllowance: number;
    topup: number;
    total: number;
  };
  onChanged: () => Promise<void>;
}) {
  const { t } = useLingui();
  const [extra, setExtra] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  function run(action: () => Promise<unknown>) {
    if (busy) return;
    void (async () => {
      setBusy(true);
      setFailed(false);
      try {
        await action();
        await onChanged();
      } catch {
        setFailed(true);
      } finally {
        setBusy(false);
      }
    })();
  }

  const credits = Number(extra);
  const valid = Number.isInteger(credits) && credits >= 1;

  function add(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    if (credits >= LARGE_TOP_UP && !confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    run(async () => {
      await rpc.creditsAdmin.grant({ organizationId: row.organizationId, credits });
      setExtra("");
    });
  }

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-border p-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-medium">{row.name}</span>
        <dl className="flex shrink-0 gap-3 text-sm tabular-nums">
          <div className="flex gap-1">
            <dt className="text-muted-foreground">
              <Trans>Total</Trans>
            </dt>
            <dd>{row.total}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="text-muted-foreground">
              <Trans>Top-up</Trans>
            </dt>
            <dd>{row.topup}</dd>
          </div>
        </dl>
      </div>
      <form onSubmit={add} className="flex items-center gap-2">
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          aria-label={t`Add credits to ${row.name}`}
          placeholder={t`Credits`}
          value={extra}
          onChange={(event) => {
            setExtra(event.target.value);
            setConfirming(false);
          }}
          className="max-w-32"
        />
        <Button type="submit" size="sm" variant="secondary" disabled={busy || !valid}>
          {confirming ? <Trans>Confirm {credits}</Trans> : <Trans>Add</Trans>}
        </Button>
      </form>
      <MonthlyForm
        // A new allowance from the server starts the field over, so it never shows a stale number.
        key={row.monthlyAllowance}
        organizationId={row.organizationId}
        name={row.name}
        monthlyAllowance={row.monthlyAllowance}
        busy={busy}
        run={run}
      />
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          <Trans>Could not save</Trans>
        </p>
      ) : null}
    </li>
  );
}

/** What each organization has left of the credits that pay for the product's own services, and a way to top them up. */
export function AdminCredits() {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const list = useQuery(queries.creditsAdmin.list.queryOptions());
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: queries.creditsAdmin.list.key() });
  return (
    <section className="mx-auto flex max-w-md flex-col gap-3 px-4 pb-8">
      <h2 className="font-medium">
        <Trans>Credits</Trans>
      </h2>
      {list.isPending ? <PageLoading /> : null}
      {list.isError ? (
        <p role="alert" className="text-sm text-destructive">
          <Trans>Could not load</Trans>
        </p>
      ) : null}
      <ul className="flex flex-col gap-2">
        {(list.data?.organizations ?? []).map((row) => (
          <CreditsRow key={row.organizationId} row={row} onChanged={refresh} />
        ))}
      </ul>
      {list.data?.truncated ? (
        <p className="text-sm text-muted-foreground">
          <Trans>Only the first organizations are shown.</Trans>
        </p>
      ) : null}
    </section>
  );
}
