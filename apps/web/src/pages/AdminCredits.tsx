import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useSpaceQueries } from "../lib/query";
import { rpc } from "../lib/rpc";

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
  const [allowance, setAllowance] = useState(String(row.monthlyAllowance));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(action: () => Promise<unknown>) {
    if (busy) return;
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
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const credits = Number(extra);
    if (!Number.isInteger(credits) || credits < 1) return;
    void run(async () => {
      await rpc.creditsAdmin.grant({ organizationId: row.organizationId, credits });
      setExtra("");
    });
  }

  function setMonthly(event: FormEvent) {
    event.preventDefault();
    const monthlyAllowance = Number(allowance);
    if (!Number.isInteger(monthlyAllowance) || monthlyAllowance < 0) return;
    void run(() =>
      rpc.creditsAdmin.setAllowance({ organizationId: row.organizationId, monthlyAllowance }),
    );
  }

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-border p-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-medium">{row.name}</span>
        <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
          {row.total} · +{row.topup}
        </span>
      </div>
      <form onSubmit={add} className="flex items-center gap-2">
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          aria-label={t`Add credits to ${row.name}`}
          placeholder={t`Credits`}
          value={extra}
          onChange={(event) => setExtra(event.target.value)}
          className="max-w-32"
        />
        <Button type="submit" size="sm" variant="secondary" disabled={busy || !extra}>
          <Trans>Add</Trans>
        </Button>
      </form>
      <form onSubmit={setMonthly} className="flex items-center gap-2">
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          aria-label={t`Monthly credits for ${row.name}`}
          value={allowance}
          onChange={(event) => setAllowance(event.target.value)}
          className="max-w-32"
        />
        <Button type="submit" size="sm" variant="secondary" disabled={busy}>
          <Trans>Monthly</Trans>
        </Button>
      </form>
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
      <ul className="flex flex-col gap-2">
        {(list.data?.organizations ?? []).map((row) => (
          <CreditsRow key={row.organizationId} row={row} onChanged={refresh} />
        ))}
      </ul>
    </section>
  );
}
