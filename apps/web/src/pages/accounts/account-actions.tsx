import type { AccountDetail, Contact, MarkInCrmInput, Signal } from "@althius/contracts";
import { committeeCreditsCeiling } from "@althius/contracts";
import { Button, Input, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ListOrdered, RefreshCw, Send } from "lucide-react";
import type { FormEvent } from "react";
import { useState } from "react";
import { EnrichScribble } from "../../components/scribble/enrich-scribble";
import type { SignalSchedule } from "../../lib/signals/signal-schedule";
import { AccountSignalsDialog } from "./account-signals-dialog";
import { DEFAULT_PEOPLE } from "./committee-search";

export interface ActionBot {
  id: string;
  name: string;
}

/** Visible chat text uses the account name; never the raw id. Fallback: domain, then the given string. */
export function accountDisplayName(
  account: Pick<AccountDetail, "name" | "domain">,
  fallback: string,
): string {
  const name = account.name?.trim();
  if (name) return name;
  const domain = account.domain?.trim();
  if (domain) return domain;
  return fallback;
}

/** Visible chat text uses the account name; tool ids stay in agentContext for the model only. */
function useRequestParts() {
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
    crm: (account: AccountDetail, contacts: Contact[], signals: Signal[]) => {
      const label = accountDisplayName(account, t`this account`);
      return {
        text: [
          t`Send ${label} to my CRM: create the company, its contacts and a note with the signals. If no CRM is connected, tell me and stop.`,
          ...known(account, contacts, signals),
        ].join("\n\n"),
        agentContext: [
          `Account id for every tool call about this account: ${account.id}.`,
          "When the records exist, call account_mark_in_crm with that account id, the CRM name and the link to the company record.",
        ].join("\n"),
      };
    },
    sequence: (account: AccountDetail, contacts: Contact[], signals: Signal[]) => {
      const label = accountDisplayName(account, t`this account`);
      const contactChannels = contacts.map(
        (c) =>
          `${c.name} (${c.id}): ${
            [
              c.email ? "email" : null,
              c.linkedinUrl ? "linkedin" : null,
              c.phone ? "whatsapp" : null,
            ]
              .filter(Boolean)
              .join(", ") || "no channels"
          }`,
      );
      return {
        text: [
          t`Draft an outreach sequence for ${label}: a few steps across e-mail, LinkedIn or WhatsApp, each addressed to one of the contacts below when it fits. Keep it proposed until I approve it.`,
          ...known(account, contacts, signals),
        ].join("\n\n"),
        agentContext: [
          `Account id for every tool call about this account: ${account.id}.`,
          "Propose the sequence with sequence_propose using that account id.",
          contactChannels.length > 0
            ? `Available channels per contact: ${contactChannels.join("; ")}. Never assign a channel to a contact that lacks it (e.g. never use linkedin if the contact has no linkedinUrl).`
            : "This account has no contacts with channels yet: enrich and find the buying committee first before proposing steps tied to a missing channel.",
          "Build an intelligent B2B tree cadence tailored to the account's segment, role, and buying signals: when starting with a LinkedIn connection request, include conditional branching (condition: 'connection_accepted', branch: 'yes' for LinkedIn message follow-ups and branch: 'no' for fallback e-mail/WhatsApp steps).",
        ].join("\n"),
      };
    },
    signals: (account: AccountDetail, contacts: Contact[], signals: Signal[]) => {
      const label = accountDisplayName(account, t`this account`);
      return {
        text: [
          t`Look for new buying signals about ${label} with the signal monitors you have, and record each new one. Skip the ones already recorded.`,
          ...known(account, contacts, signals),
        ].join("\n\n"),
        agentContext: [
          `Account id for every tool call about this account: ${account.id}.`,
          "Record each new signal with signal_add using that account id.",
        ].join("\n"),
      };
    },
    enrich: (account: AccountDetail) => {
      const name = accountDisplayName(account, t`this account`);
      return {
        text: t`Enrich ${name}: find the website, CNPJ, company size and the buying committee with verified contacts.`,
        agentContext: [
          `Account id for every tool call about this account: ${account.id}.`,
          "Find the website, CNPJ, company size and the buying committee with verified contacts. If structured lookups return no decision-makers, fall back to web_search, web_fetch, or computer tools on the company's website and public pages to identify directors/leadership and save them with contact_add.",
        ].join("\n"),
      };
    },
  };
}

/** Button that asks the workspace bot to enrich an account, showing the credit reservation ceiling. */
export function EnrichAccountAction({
  account,
  bots,
  onAsk,
}: {
  account: AccountDetail;
  bots: ActionBot[];
  onAsk: (botId: string, text: string, agentContext?: string) => Promise<void>;
}) {
  const { t } = useLingui();
  const parts = useRequestParts();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = bots[0]?.id;

  if (account.archivedAt || !chosen) return null;

  async function runEnrich() {
    if (busy || !chosen) return;
    setBusy(true);
    setFailed(false);
    try {
      const request = parts.enrich(account);
      await onAsk(chosen, request.text, request.agentContext);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void runEnrich()}>
        <EnrichScribble size={16} />
        <Trans>Enrich account</Trans>
      </Button>
      {committeeCreditsCeiling(DEFAULT_PEOPLE) > 0 ? (
        <span className="text-xs text-muted-foreground">
          {t`Reserves ${committeeCreditsCeiling(DEFAULT_PEOPLE)} credits`}
        </span>
      ) : null}
      {failed ? (
        <p role="alert" className="text-[13px] text-destructive">
          <Trans>Couldn't do it. Try again.</Trans>
        </p>
      ) : null}
    </div>
  );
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
  showEnrich = true,
  onAsk,
  onSchedule,
  onMarkInCrm,
}: {
  account: AccountDetail;
  contacts: Contact[];
  signals: Signal[];
  bots: ActionBot[];
  /** Repeats a search for signals on a bot's routines; absent where this screen cannot schedule. */
  onSchedule?:
    | ((input: {
        botId: string;
        name: string;
        prompt: string;
        agentContext: string;
        schedule: SignalSchedule;
      }) => Promise<void>)
    | undefined;
  /** The account already has a proposed, active or paused sequence. */
  hasSequence: boolean;
  canCreateSequence?: boolean;
  showEnrich?: boolean;
  onAsk: (botId: string, text: string, agentContext?: string) => Promise<void>;
  onMarkInCrm: (input: Omit<MarkInCrmInput, "id">) => Promise<void>;
}) {
  const { t } = useLingui();
  const parts = useRequestParts();
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState(false);
  const [signalsOpen, setSignalsOpen] = useState(false);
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

  const ask = (request: { text: string; agentContext: string }) =>
    chosen ? run(() => onAsk(chosen, request.text, request.agentContext)) : Promise.resolve();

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
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {showEnrich && chosen ? (
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void ask(parts.enrich(account))}
            >
              <EnrichScribble size={16} />
              <Trans>Enrich account</Trans>
            </Button>
            {committeeCreditsCeiling(DEFAULT_PEOPLE) > 0 ? (
              <span className="text-xs text-muted-foreground">
                {t`Reserves ${committeeCreditsCeiling(DEFAULT_PEOPLE)} credits`}
              </span>
            ) : null}
          </div>
        ) : null}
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
            onClick={() => void ask(parts.sequence(account, contacts, signals))}
          >
            <ListOrdered strokeWidth={1.8} aria-hidden="true" />
            <Trans>Propose a sequence</Trans>
          </Button>
        ) : null}
        {chosen ? (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => setSignalsOpen(true)}>
            <RefreshCw strokeWidth={1.8} aria-hidden="true" />
            <Trans>Search for new signals</Trans>
          </Button>
        ) : null}
      </div>
      <AccountSignalsDialog
        open={signalsOpen}
        account={{
          id: account.id,
          name: accountDisplayName(account, t`this account`),
          domain: account.domain ?? null,
        }}
        bots={bots}
        onAsk={onAsk}
        onSchedule={onSchedule}
        onClose={() => setSignalsOpen(false)}
      />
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
                    onClick={() => void ask(parts.crm(account, contacts, signals))}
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
