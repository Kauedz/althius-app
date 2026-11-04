import type { CompanyRegistry } from "@althius/contracts";
import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, type ReactNode, useState } from "react";

/** 11222333000181 as 11.222.333/0001-81. */
function formatCnpj(digits: string): string {
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

/** 1133334444 as (11) 3333-4444, and 11999998888 as (11) 99999-8888. */
function formatPhone(digits: string): string {
  return digits.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");
}

function Row({ label, value }: { label: ReactNode; value: string | undefined }) {
  if (!value) return null;
  return (
    <div className="flex gap-3 text-sm">
      <dt className="w-32 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{value}</dd>
    </div>
  );
}

/** What the public company registry says about the account's CNPJ, or a field to ask for it. */
export function AccountRegistry({
  legalIdentifier,
  registry,
  onRefresh,
  onClear,
}: {
  legalIdentifier: string | null;
  registry: CompanyRegistry | null;
  /** Looks the CNPJ up; without one, the CNPJ already saved. */
  onRefresh: (cnpj: string | undefined) => Promise<void>;
  /** Forgets the result and the CNPJ, so another can be looked up. */
  onClear: () => Promise<void>;
}) {
  const { t } = useLingui();
  const [cnpj, setCnpj] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await action();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const error = failed ? (
    <p role="alert" className="text-[13px] text-destructive">
      <Trans>Couldn't look it up. Check the CNPJ and try again.</Trans>
    </p>
  ) : null;

  if (!registry) {
    return (
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (cnpj.trim()) void run(() => onRefresh(cnpj.trim()));
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <Input
          aria-label={t`CNPJ`}
          placeholder={t`CNPJ`}
          value={cnpj}
          onChange={(event) => setCnpj(event.target.value)}
          className="max-w-56"
        />
        <Button type="submit" variant="outline" size="sm" disabled={busy || !cnpj.trim()}>
          <Trans>Look up</Trans>
        </Button>
        {error}
      </form>
    );
  }
  return (
    <>
      <dl className="flex flex-col gap-1.5">
        <Row label={<Trans>Legal name</Trans>} value={registry.legalName} />
        <Row label={<Trans>Trade name</Trans>} value={registry.tradeName} />
        <Row label={<Trans>Status</Trans>} value={registry.status} />
        <Row
          label={<Trans>CNPJ</Trans>}
          value={legalIdentifier ? formatCnpj(legalIdentifier) : undefined}
        />
        <Row
          label={<Trans>Opened</Trans>}
          value={registry.openedAt ? new Date(registry.openedAt).toLocaleDateString() : undefined}
        />
        <Row label={<Trans>Main activity</Trans>} value={registry.mainActivity} />
        <Row label={<Trans>Email</Trans>} value={registry.email} />
        <Row
          label={<Trans>Phone</Trans>}
          value={registry.phone ? formatPhone(registry.phone) : undefined}
        />
        <Row
          label={<Trans>Location</Trans>}
          value={[registry.city, registry.state].filter(Boolean).join(", ") || undefined}
        />
      </dl>
      <div className="flex items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void run(() => onRefresh(undefined))}
        >
          <Trans>Refresh</Trans>
        </Button>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(onClear)}>
          <Trans>Remove</Trans>
        </Button>
        {error}
      </div>
    </>
  );
}
