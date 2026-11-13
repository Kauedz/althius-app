import type { AccountCrmLink, CheckAccountCrmResult } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";

/**
 * Where the account stands in the CRM, in the header's line: the CRM it is in, or a way to ask whether it is in one.
 * It shows nothing when no CRM is connected and the account is in none, and what a CRM only suggests waits for a yes.
 */
export function AccountCrm({
  link,
  connected,
  archived,
  onCheck,
  onConfirm,
}: {
  link: AccountCrmLink | null | undefined;
  /** A CRM that can be read is connected. */
  connected: boolean;
  archived: boolean;
  onCheck: () => Promise<CheckAccountCrmResult>;
  onConfirm: (provider: string, externalId: string) => Promise<CheckAccountCrmResult>;
}) {
  const { t } = useLingui();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckAccountCrmResult | null>(null);
  const [failed, setFailed] = useState(false);

  async function run(action: () => Promise<CheckAccountCrmResult>) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      setResult(await action());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  if (link?.status === "active") {
    const label = t`In ${link.label}`;
    return link.url ? (
      <a
        href={link.url}
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-3 hover:text-foreground"
      >
        {label}
      </a>
    ) : (
      <span>{label}</span>
    );
  }
  if (!connected || archived) return null;
  const suggestion = result?.status === "suggested" ? result.suggestion : null;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {suggestion ? (
        <>
          <span>
            <Trans>
              Is it {suggestion.name} in {suggestion.label}?
            </Trans>
          </span>
          <Button
            variant="outline"
            size="xs"
            disabled={busy}
            onClick={() => void run(() => onConfirm(suggestion.provider, suggestion.externalId))}
          >
            <Trans>Yes</Trans>
          </Button>
        </>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 h-7 text-muted-foreground"
          disabled={busy}
          onClick={() => void run(onCheck)}
        >
          <Trans>Check in CRM</Trans>
        </Button>
      )}
      {result?.status === "not_found" ? (
        <span role="status">
          <Trans>Not in the CRM</Trans>
        </span>
      ) : null}
      {failed ? (
        <span role="alert" className="text-destructive">
          <Trans>Couldn't do that. Try again.</Trans>
        </span>
      ) : null}
    </span>
  );
}
