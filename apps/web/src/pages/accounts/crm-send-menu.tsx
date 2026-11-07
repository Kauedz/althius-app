import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useCrm } from "../../lib/crm/use-crm";

/**
 * Sends the chosen accounts to a CRM. It lists only the CRMs connected right now, and says so when there is none,
 * so nothing is sent to a place that is not there.
 */
export function CrmSendMenu({ accountIds, onSent }: { accountIds: string[]; onSent?: () => void }) {
  const { t } = useLingui();
  const crm = useCrm();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  async function send(connectionId: string, label: string) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    setOutcome(null);
    try {
      const result = await crm.send(connectionId, accountIds);
      const sent = result.sent;
      setFailed(result.failed.length > 0);
      setOutcome(
        result.failed.length > 0
          ? t`${sent} sent to ${label}, ${result.failed.length} failed`
          : t`${sent} sent to ${label}`,
      );
      if (result.failed.length === 0) onSent?.();
    } catch {
      setFailed(true);
      setOutcome(t`Couldn't do that. Try again.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="flex items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button size="sm" variant="outline" disabled={busy || accountIds.length === 0} />}
        >
          <Trans>Send to CRM</Trans>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          {crm.destinations.length === 0 ? (
            <p role="status" className="px-2 py-1.5 text-[13px] text-muted-foreground">
              <Trans>No CRM connected. Connect HubSpot, Pipedrive or Salesforce first.</Trans>
            </p>
          ) : (
            crm.destinations.map((destination) => (
              <DropdownMenuItem
                key={destination.id}
                onClick={() => void send(destination.id, destination.label)}
              >
                {destination.label}
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {outcome ? (
        <span
          role={failed ? "alert" : "status"}
          className={failed ? "text-[13px] text-destructive" : "text-[13px] text-muted-foreground"}
        >
          {outcome}
        </span>
      ) : null}
    </span>
  );
}
