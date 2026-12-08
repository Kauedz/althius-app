import { type CreditCodeCreated, formatCreditCode } from "@althius/contracts";
import { Button, Input, Label, Meter, MeterIndicator, MeterTrack } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { PageLoading } from "../components/PageLoading";
import { formatBrl } from "../lib/money";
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

type RowCost = {
  kipflow: number;
  treg: number;
  apify: number;
  total: number;
  cap: number;
  ownCap: boolean;
};

/** This client's own monthly limit for what the paid data services may cost, in reais, or the deployment's again. */
function CostCapForm({
  organizationId,
  name,
  cost,
  busy,
  run,
}: {
  organizationId: string;
  name: string;
  cost: RowCost;
  busy: boolean;
  run: (action: () => Promise<unknown>) => void;
}) {
  const { t } = useLingui();
  const [cap, setCap] = useState(String(cost.cap));

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = Number(cap);
    if (!Number.isFinite(value) || value < 0) return;
    run(() => rpc.creditsAdmin.setCostCap({ organizationId, capBrl: value }));
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <Input
        type="number"
        inputMode="decimal"
        min={0}
        step="0.01"
        aria-label={t`Data limit for ${name}, in reais`}
        value={cap}
        onChange={(event) => setCap(event.target.value)}
        className="max-w-32"
      />
      <Button type="submit" size="sm" variant="secondary" disabled={busy}>
        <Trans>Set limit</Trans>
      </Button>
      {cost.ownCap ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => run(() => rpc.creditsAdmin.setCostCap({ organizationId, capBrl: null }))}
        >
          <Trans>Use default</Trans>
        </Button>
      ) : null}
    </form>
  );
}

/** What the paid data services cost this client this month, against its limit, with each service's share. */
function CostMeter({ name, cost }: { name: string; cost: RowCost }) {
  const { t, i18n } = useLingui();
  const money = (reais: number) => formatBrl(reais, i18n.locale);
  const near = cost.cap > 0 && cost.total >= cost.cap * 0.9;
  return (
    <div className="flex flex-col gap-1">
      <Meter
        value={Math.min(cost.total, cost.cap)}
        min={0}
        max={Math.max(cost.cap, 0.01)}
        aria-label={t`Data cost this month for ${name}`}
      >
        <MeterTrack>
          <MeterIndicator className={near ? "bg-destructive" : undefined} />
        </MeterTrack>
      </Meter>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted-foreground tabular-nums">
        <span>{t`${money(cost.total)} of ${money(cost.cap)} in data this month`}</span>
        <span>
          {cost.kipflow > 0 ? `Kipflow ${money(cost.kipflow)} · ` : ""}Treg.to {money(cost.treg)} ·
          Apify {money(cost.apify)}
        </span>
      </div>
    </div>
  );
}

function CreditsRow({
  row,
  onChanged,
}: {
  row: {
    organizationId: string;
    name: string;
    owner: { name: string; email: string } | null;
    monthlyAllowance: number;
    monthlyRemaining: number;
    topup: number;
    total: number;
    cost: RowCost;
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

  const used = Math.max(0, row.monthlyAllowance - row.monthlyRemaining);
  const percent =
    row.monthlyAllowance > 0 ? Math.min(100, Math.round((used / row.monthlyAllowance) * 100)) : 0;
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
        <div className="flex min-w-0 flex-col">
          <span className="min-w-0 truncate font-medium">{row.name}</span>
          {row.owner ? (
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              {row.owner.name} · {row.owner.email}
            </span>
          ) : null}
        </div>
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
      <div className="flex flex-col gap-1">
        <div
          role="progressbar"
          aria-label={t`Used this month by ${row.name}`}
          aria-valuemin={0}
          aria-valuemax={row.monthlyAllowance}
          aria-valuenow={used}
          className="h-1.5 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {t`${used} of ${row.monthlyAllowance} used this month`}
        </span>
      </div>
      <CostMeter name={row.name} cost={row.cost} />
      <details className="group">
        <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
          <Trans>Adjust credits and limit</Trans>
        </summary>
        <div className="mt-2 flex flex-col gap-2">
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
          <CostCapForm
            // A new limit from the server starts the field over, so it never shows a stale number.
            key={`${row.cost.cap}:${row.cost.ownCap}`}
            organizationId={row.organizationId}
            name={row.name}
            cost={row.cost}
            busy={busy}
            run={run}
          />
        </div>
      </details>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          <Trans>Could not save</Trans>
        </p>
      ) : null}
    </li>
  );
}

/**
 * Makes a credit code for a customer who paid outside the app, such as by boleto: the customer redeems it in their
 * workspace. The code is shown once, right here, since only its hash is kept.
 * Copiado do OpenBot: o gerador de códigos do admin (credit-codes.ts) -> este formulário.
 */
function CreditCodeForm() {
  const { t } = useLingui();
  const fieldId = useId();
  const [credits, setCredits] = useState("");
  const [note, setNote] = useState("");
  const [uses, setUses] = useState("1");
  const [days, setDays] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [made, setMade] = useState<CreditCodeCreated | null>(null);
  const [copied, setCopied] = useState(false);
  const amount = Number(credits);
  const maxRedemptions = Number(uses);
  const validDays = days.trim() === "" ? null : Number(days);
  const valid =
    Number.isInteger(amount) &&
    amount >= 1 &&
    Number.isInteger(maxRedemptions) &&
    maxRedemptions >= 1 &&
    (validDays === null || (Number.isInteger(validDays) && validDays >= 1));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setFailed(false);
    setCopied(false);
    try {
      setMade(
        await rpc.creditsAdmin.createCode({ credits: amount, maxRedemptions, validDays, note }),
      );
      setCredits("");
      setNote("");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="rounded-xl border border-border p-3" data-testid="credit-code-admin">
      <summary className="cursor-pointer text-sm font-medium">
        <Trans>New credit code</Trans>
      </summary>
      <form onSubmit={submit} className="mt-3 flex flex-col gap-3">
        <div className="flex flex-wrap gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${fieldId}-credits`}>
              <Trans>Credits</Trans>
            </Label>
            <Input
              id={`${fieldId}-credits`}
              type="number"
              inputMode="numeric"
              min={1}
              value={credits}
              onChange={(event) => setCredits(event.target.value)}
              className="max-w-32"
            />
          </div>
          <div className="flex min-w-48 flex-1 flex-col gap-1">
            <Label htmlFor={`${fieldId}-note`}>
              <Trans>Note</Trans>
            </Label>
            <Input
              id={`${fieldId}-note`}
              maxLength={200}
              placeholder={t`Customer and boleto`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
        </div>
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
            <Trans>More options</Trans>
          </summary>
          <div className="mt-2 flex flex-wrap gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${fieldId}-uses`}>
                <Trans>Workspaces that can use it</Trans>
              </Label>
              <Input
                id={`${fieldId}-uses`}
                type="number"
                inputMode="numeric"
                min={1}
                value={uses}
                onChange={(event) => setUses(event.target.value)}
                className="max-w-32"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${fieldId}-days`}>
                <Trans>Expires in days</Trans>
              </Label>
              <Input
                id={`${fieldId}-days`}
                type="number"
                inputMode="numeric"
                min={1}
                placeholder={t`Never`}
                value={days}
                onChange={(event) => setDays(event.target.value)}
                className="max-w-32"
              />
            </div>
          </div>
        </details>
        <div>
          <Button type="submit" size="sm" disabled={busy || !valid}>
            <Trans>Create code</Trans>
          </Button>
        </div>
      </form>
      {made ? (
        <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="credit-code-made">
          <code className="rounded-md bg-muted px-2 py-1 font-mono text-sm tracking-wider">
            {formatCreditCode(made.code)}
          </code>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              void navigator.clipboard
                .writeText(formatCreditCode(made.code))
                .then(() => setCopied(true));
            }}
          >
            {copied ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
          </Button>
          <span className="text-xs text-muted-foreground">
            <Trans>Shown only now.</Trans>
          </span>
        </div>
      ) : null}
      {failed ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          <Trans>Could not save</Trans>
        </p>
      ) : null}
    </details>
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
    <section className="flex flex-col gap-3">
      <CreditCodeForm />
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
