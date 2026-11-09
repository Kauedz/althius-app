import type { AccountDetail, Contact, MarkInCrmInput, Signal } from "@althius/contracts";
import { Button, Input, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ListOrdered, RefreshCw, Send } from "lucide-react";
import { type FormEvent, useState } from "react";

export interface ActionBot {
  id: string;
  name: string;
}

/** What the bot needs to carry the account to a CRM, or to look for more signals, written as the user would. */
function useRequestTexts() {
  const { t } = useLingui();
  const known = (account: AccountDetail, contacts: Contact[], signals: Signal[]) => {
    const people = contacts.map((contact) =>
      [contact.name, contact.role, contact.email, contact.phone, contact.linkedinUrl]
        .filter(Boolean)
        .join(", "),
    );
    const seen = signals.map((signal) =>
      [signal.phrase, signal.source, new Date(signal.firedAt).toLocaleDateString()]
        .filter(Boolean)
        .join(", "),
    );
    return [
      t`Company: ${account.name}`,
      account.domain ? t`Website: ${account.domain}` : null,
      account.segment ? t`Segment: ${account.segment}` : null,
      people.length > 0 ? [t`Contacts:`, ...people.map((line) => `- ${line}`)].join("\n") : null,
      seen.length > 0 ? [t`Signals:`, ...seen.map((line) => `- ${line}`)].join("\n") : null,
    ].filter(Boolean) as string[];
  };
  return {
    crm: (account: AccountDetail, contacts: Contact[], signals: Signal[]) =>
      [
        t`Send this account to my CRM with the CRM tools you have connected: create the company, its contacts and a note with the signals. If no CRM tool is connected, tell me and stop.`,
        t`When the records exist, call account_mark_in_crm with accountId ${account.id}, the CRM name and the link to the company record.`,
        ...known(account, contacts, signals),
      ].join("\n\n"),
    sequence: (account: AccountDetail, contacts: Contact[], signals: Signal[]) =>
      [
        t`Draft an outreach sequence for this account and propose it with sequence_propose using accountId ${account.id}: a few steps across e-mail, LinkedIn or WhatsApp, each addressed to one of the contacts below when it fits. It stays proposed until I approve it.`,
        ...known(account, contacts, signals),
      ].join("\n\n"),
    signals: (account: AccountDetail, contacts: Contact[], signals: Signal[]) =>
      [
        t`Look for new buying signals about this account with the signal monitors you have, and record each new one with signal_add using accountId ${account.id}. Skip the ones already recorded.`,
        ...known(account, contacts, signals),
      ].join("\n\n"),
  };
}

/**
 * Send to CRM and Search for new signals. Both ask a bot, which does the work with its own tools; Send to CRM can
 * also be done by hand, for an account the user already put in the CRM. Nothing here for an archived account.
 */
export function AccountActions({
  account,
  contacts,
  signals,
  bots,
  hasSequence,
  canCreateSequence = true,
  onAsk,
  onMarkInCrm,
}: {
  account: AccountDetail;
  contacts: Contact[];
  signals: Signal[];
  bots: ActionBot[];
  /** The account already has a proposed, active or paused sequence. */
  hasSequence: boolean;
  canCreateSequence?: boolean;
  onAsk: (botId: string, text: string) => Promise<void>;
  onMarkInCrm: (input: Omit<MarkInCrmInput, "id">) => Promise<void>;
}) {
  const { t } = useLingui();
  const texts = useRequestTexts();
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState(false);
  const [botId, setBotId] = useState("");
  const [crm, setCrm] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = botId || bots[0]?.id;

  if (account.archivedAt) return null;

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await action();
      setOpen(false);
      setManual(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const ask = (text: string) => (chosen ? run(() => onAsk(chosen, text)) : Promise.resolve());

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!crm.trim()) return;
    await run(() =>
      onMarkInCrm({ crmName: crm.trim(), ...(link.trim() ? { crmUrl: link.trim() } : {}) }),
    );
  }

  const error = failed ? (
    <p role="alert" className="text-[13px] text-destructive">
      <Trans>Couldn't do it. Try again.</Trans>
    </p>
  ) : null;

  return (
    <div className="flex flex-col gap-3 border-b border-border pb-4">
      <div className="flex flex-wrap items-center gap-2">
        {account.sentToCrmAt ? (
          <p className="text-sm">
            {account.crmUrl ? (
              <a
                href={account.crmUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-3"
              >
                <Trans>Sent to {account.crmName}</Trans>
              </a>
            ) : (
              <Trans>Sent to {account.crmName}</Trans>
            )}
          </p>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            <Send strokeWidth={1.8} aria-hidden="true" />
            <Trans>Send to CRM</Trans>
          </Button>
        )}
        {chosen && !hasSequence ? (
          <Button
            variant="outline"
            size="sm"
            disabled={busy || !canCreateSequence}
            title={
              !canCreateSequence
                ? t`Assigned to ${account.assignedUserName || "another user"}. Only the assigned owner can start sequences.`
                : undefined
            }
            onClick={() => void ask(texts.sequence(account, contacts, signals))}
          >
            <ListOrdered strokeWidth={1.8} aria-hidden="true" />
            <Trans>Propose a sequence</Trans>
          </Button>
        ) : null}
        {chosen ? (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void ask(texts.signals(account, contacts, signals))}
          >
            <RefreshCw strokeWidth={1.8} aria-hidden="true" />
            <Trans>Search for new signals</Trans>
          </Button>
        ) : null}
      </div>
      {open && !account.sentToCrmAt ? (
        <section className="flex flex-col gap-3 rounded-lg border border-border p-4">
          <p className="text-sm">
            <Trans>Goes to the CRM: the company, its contacts and a note with the signals.</Trans>
          </p>
          {manual ? (
            <form onSubmit={save} className="flex flex-wrap items-center gap-2">
              <Input
                aria-label={t`CRM`}
                placeholder={t`CRM`}
                value={crm}
                onChange={(event) => setCrm(event.target.value)}
                className="max-w-44"
              />
              <Input
                aria-label={t`Link`}
                placeholder={t`Link`}
                value={link}
                onChange={(event) => setLink(event.target.value)}
                className="max-w-64"
              />
              <Button type="submit" size="sm" disabled={busy || !crm.trim()}>
                <Trans>Save</Trans>
              </Button>
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {chosen ? (
                <>
                  {bots.length > 1 ? (
                    <NativeSelect
                      aria-label={t`Bot`}
                      value={chosen}
                      onChange={(event) => setBotId(event.target.value)}
                    >
                      {bots.map((bot) => (
                        <NativeSelectOption key={bot.id} value={bot.id}>
                          {bot.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  ) : null}
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => void ask(texts.crm(account, contacts, signals))}
                  >
                    <Trans>Ask the bot</Trans>
                  </Button>
                </>
              ) : null}
              <Button variant="outline" size="sm" onClick={() => setManual(true)}>
                <Trans>Mark as in CRM</Trans>
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
                <Trans>Cancel</Trans>
              </Button>
            </div>
          )}
          {error}
        </section>
      ) : (
        error
      )}
    </div>
  );
}
