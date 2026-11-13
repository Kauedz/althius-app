import { Button, Input, Label } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useSpaceQueries } from "../lib/query";
import { rpc } from "../lib/rpc";

function Form({ brlPerUsd, capBrl }: { brlPerUsd: number; capBrl: number }) {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const [rate, setRate] = useState(String(brlPerUsd));
  const [cap, setCap] = useState(String(capBrl));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const rateValue = Number(rate);
  const capValue = Number(cap);
  const valid =
    rateValue > 0 && Number.isFinite(rateValue) && capValue >= 0 && Number.isFinite(capValue);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !valid) return;
    setBusy(true);
    setFailed(false);
    try {
      await rpc.costSettings.save({ brlPerUsd: rateValue, capBrl: capValue });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queries.costSettings.get.key() }),
        queryClient.invalidateQueries({ queryKey: queries.creditsAdmin.list.key() }),
      ]);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-wrap items-end gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="cost-rate" className="text-muted-foreground">
          <Trans>US$ 1 in reais</Trans>
        </Label>
        <Input
          id="cost-rate"
          type="number"
          inputMode="decimal"
          min={0.01}
          step="0.01"
          value={rate}
          onChange={(event) => setRate(event.target.value)}
          className="w-32"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="cost-cap" className="text-muted-foreground">
          <Trans>Monthly data limit per client, in reais</Trans>
        </Label>
        <Input
          id="cost-cap"
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          value={cap}
          onChange={(event) => setCap(event.target.value)}
          className="w-40"
        />
      </div>
      <Button type="submit" variant="secondary" disabled={busy || !valid}>
        <Trans>Save</Trans>
      </Button>
      {failed ? (
        <p role="alert" className="w-full text-sm text-destructive">
          <Trans>Could not save</Trans>
        </p>
      ) : null}
    </form>
  );
}

/** The rate for dollars and the default monthly limit for what the paid data services may cost one client, in reais. */
export function AdminCostSettings() {
  const queries = useSpaceQueries();
  const settings = useQuery(queries.costSettings.get.queryOptions());
  if (!settings.data) return null;
  return (
    <Form
      // A saved value from the server starts the fields over, so they never show a stale number.
      key={`${settings.data.brlPerUsd}:${settings.data.capBrl}`}
      brlPerUsd={settings.data.brlPerUsd}
      capBrl={settings.data.capBrl}
    />
  );
}
