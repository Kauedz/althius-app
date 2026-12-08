import { Badge, buttonVariants } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useSpaceQueries } from "../lib/query";

type ProviderRow = {
  id: string;
  name: string;
  configured: boolean;
  status: string;
  plan?: string;
  used?: number;
  cap?: number;
  unit?: "usd" | "credits" | "requests";
  resetAt?: string;
  expiresAt?: string;
  warning: boolean;
  billingUrl?: string;
  detail?: string;
};

function statusLabel(status: string, t: (strings: TemplateStringsArray) => string): string {
  switch (status) {
    case "ok":
      return t`valid`;
    case "low":
      return t`Low balance`;
    case "exhausted":
      return t`Balance exhausted`;
    case "not_configured":
      return t`Not set`;
    case "sem_acesso":
      return t`sem acesso`;
    case "expirado":
      return t`expirado`;
    case "invalid":
      return t`Invalid key`;
    case "healthy":
      return t`Healthy`;
    case "unhealthy":
      return t`Unhealthy`;
    default:
      return t`Unavailable`;
  }
}

function money(
  used: number | undefined,
  cap: number | undefined,
  unit: ProviderRow["unit"],
  locale: string,
) {
  const format = (value: number) =>
    unit === "usd"
      ? value.toLocaleString(locale, { style: "currency", currency: "USD" })
      : value.toLocaleString(locale);
  if (used === undefined && cap === undefined) return undefined;
  if (used !== undefined && cap !== undefined) return `${format(used)} / ${format(cap)}`;
  if (used !== undefined) return format(used);
  return cap !== undefined ? format(cap) : undefined;
}

function formatWhen(iso: string | undefined, locale: string): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toLocaleString(locale, { timeZone: "America/Sao_Paulo" });
}

/** Live API balance and health, only on the operator console. Secrets are never shown. */
export function ApiBalancesPanel() {
  const { t, i18n } = useLingui();
  const queries = useSpaceQueries();
  const balances = useQuery({
    ...queries.apiBalances.list.queryOptions(),
    staleTime: 15_000,
  });

  if (balances.isError) {
    return (
      <section
        aria-label={t`API balances`}
        className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 text-card-foreground"
      >
        <h2 className="font-medium">
          <Trans>API balances</Trans>
        </h2>
        <p role="alert" className="text-sm text-destructive">
          <Trans>Could not read API balances</Trans>
        </p>
      </section>
    );
  }

  const rows: ProviderRow[] = balances.data?.providers ?? [];
  const warning = Boolean(balances.data?.warning);

  return (
    <section
      aria-label={t`API balances`}
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">
          <Trans>API balances</Trans>
        </h2>
        {warning ? (
          <Badge variant="destructive">
            <Trans>Low balance</Trans>
          </Badge>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">
        <Trans>Usage and health of the APIs this deployment uses. Keys are never shown.</Trans>
      </p>
      {balances.isPending && rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <Trans>Loading API balances…</Trans>
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((row) => {
            const usage = money(row.used, row.cap, row.unit, i18n.locale);
            const reset = formatWhen(row.resetAt ?? row.expiresAt, i18n.locale);
            return (
              <li
                key={row.id}
                className="flex flex-col gap-1 rounded-lg border border-border/70 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{row.name}</span>
                  <Badge
                    variant={row.warning ? "destructive" : row.configured ? "secondary" : "outline"}
                  >
                    {statusLabel(row.status, t)}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-baseline gap-x-3 text-sm text-muted-foreground tabular-nums">
                  {row.plan ? <span>{row.plan}</span> : null}
                  {usage ? <span>{usage}</span> : null}
                  {reset ? (
                    <span>{row.resetAt ? t`Resets ${reset}` : t`Expires ${reset}`}</span>
                  ) : null}
                </div>
                {row.detail ? <p className="text-sm">{row.detail}</p> : null}
                {row.billingUrl ? (
                  <a
                    className={`${buttonVariants({ variant: "link", size: "sm" })} h-auto w-fit px-0`}
                    href={row.billingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Trans>Billing</Trans>
                    <ExternalLink className="ml-1 size-3" aria-hidden />
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
