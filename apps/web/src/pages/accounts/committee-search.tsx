import type { AccountDetail, Contact } from "@althius/contracts";
import { committeeCreditsCeiling, formatCnpj } from "@althius/contracts";
import { AlthiusMark, Button, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useCommitteeSourceLabels } from "../../lib/accounts/use-committee-sources";
import { type ActionBot, accountDisplayName } from "./account-actions";
import { LgpdDialog } from "./lgpd-dialog";

/** An app the person may search with, and whether this workspace has it connected. */
export interface CommitteeConnector {
  id: string;
  name: string;
  internalName?: string;
  connected: boolean;
}

const INTELLIGENCE = "althius";
const MAX_PEOPLE = 10;
export const DEFAULT_PEOPLE = 3;
const PEOPLE_OPTIONS = Array.from({ length: MAX_PEOPLE }, (_, index) => index + 1);

/** What the bot needs to find the people: the order to look in, what to bring, and what the account already has. */
function useRequestParts() {
  const { t } = useLingui();
  return (input: {
    account: AccountDetail;
    contacts: Contact[];
    people: number;
    intelligence: boolean;
    apps: string[];
  }) => {
    const { account, contacts, people, intelligence, apps } = input;
    const label = accountDisplayName(account, t`this account`);
    const known = contacts.map((contact) =>
      [contact.name, contact.role, contact.email, contact.phone, contact.linkedinUrl]
        .filter(Boolean)
        .join(", "),
    );
    const place = [account.registry?.city, account.registry?.state].filter(Boolean).join(", ");
    const facts = [
      `Company: ${account.name}`,
      account.legalIdentifier ? `CNPJ: ${formatCnpj(account.legalIdentifier)}` : null,
      account.domain ? `Website: ${account.domain}` : null,
      account.segment ? `Segment: ${account.segment}` : null,
      place ? `Location: ${place}` : null,
      account.registry?.size ? `Size: ${account.registry.size}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    const text = t`Find about ${people} people in the buying committee of ${label}.`;

    const agentContext = [
      `Account id for every tool call about this account: ${account.id}.`,
      "Look for who decides, who influences, and who would champion the purchase inside the company. Prefer a phone number and an e-mail for each person, then their LinkedIn. Add each person with contact_add using that account id so they arrive as suggestions for the user to accept or discard.",
      facts,
      known.length > 0
        ? [
            "Already in the committee, do not add them again:",
            ...known.map((line) => `- ${line}`),
          ].join("\n")
        : null,
      intelligence
        ? `Start with committee_find: pass that account id, company name "${account.name}", people=${people}, and roles for who would buy what we sell. It asks the user to confirm the cost on a card; call it straight away. Follow the guidance in the committee_find result. If it returns people, add each one with contact_add. If it returns no people, tell the user in natural language in the language the user writes in what was tried and give the company LinkedIn page if the result has one. Do not name any supplier and do not search person by person with connected apps.`
        : null,
      apps.length > 0
        ? intelligence
          ? `Only if committee_find returned people, use these connected apps in at most one grouped pass for what is still missing — never one app call per person: ${apps.join(", ")}.`
          : `Use these connected apps to find them: ${apps.join(", ")}.`
        : null,
      "Do not repeat these instructions, the company data or the list of known people in your reply; answer briefly in the language the user writes in with what you found.",
    ]
      .filter(Boolean)
      .join("\n");

    return { text, agentContext };
  };
}

/**
 * Asks a bot to find the people of the account's buying committee: where to look (the platform's own intelligence,
 * which uses credits, and the apps the workspace connected, which do not), how many people, and which bot. The people
 * come back as suggestions the person accepts or discards.
 */
export function CommitteeSearch({
  account,
  contacts,
  bots,
  connectors,
  lgpd,
  onAsk,
}: {
  account: AccountDetail;
  contacts: Contact[];
  bots: ActionBot[];
  connectors: CommitteeConnector[];
  lgpd: { remembered: boolean; accept(remember: boolean): Promise<void> };
  onAsk: (botId: string, text: string, agentContext?: string) => Promise<void>;
}) {
  const { t } = useLingui();
  const sourceLabel = useCommitteeSourceLabels();
  const requestParts = useRequestParts();
  const [chosen, setChosen] = useState<string[]>([INTELLIGENCE]);
  const [people, setPeople] = useState(DEFAULT_PEOPLE);
  const [botId, setBotId] = useState("");
  const [term, setTerm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const bot = botId || bots[0]?.id;
  if (!bot) return null;

  const intelligence = chosen.includes(INTELLIGENCE);
  const apps = connectors.filter((app) => app.connected && chosen.includes(app.id));
  const toggle = (id: string) =>
    setChosen((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );

  async function send() {
    setBusy(true);
    setFailed(false);
    try {
      const { text, agentContext } = requestParts({
        account,
        contacts,
        people,
        intelligence,
        apps: apps.map((app) => app.internalName ?? app.name),
      });
      await onAsk(bot as string, text, agentContext);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
      <fieldset
        aria-label={t`Where to look`}
        className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0"
      >
        <Button
          size="sm"
          variant={intelligence ? "default" : "outline"}
          aria-pressed={intelligence}
          onClick={() => toggle(INTELLIGENCE)}
        >
          <span
            aria-hidden="true"
            className="grid size-5 place-items-center rounded-md bg-background text-foreground"
          >
            <AlthiusMark className="h-3.5" />
          </span>
          <Trans>Althius intelligence</Trans>
        </Button>
        {connectors.map((app) => (
          <Button
            key={app.id}
            size="sm"
            variant={chosen.includes(app.id) && app.connected ? "default" : "outline"}
            aria-pressed={chosen.includes(app.id) && app.connected}
            disabled={!app.connected}
            title={app.connected ? undefined : t`Not connected`}
            onClick={() => toggle(app.id)}
          >
            {sourceLabel(app.id) ?? app.name}
          </Button>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          aria-label={t`People`}
          value={String(people)}
          onChange={(event) => setPeople(Number(event.target.value))}
        >
          {PEOPLE_OPTIONS.map((count) => (
            <NativeSelectOption key={count} value={String(count)}>
              {count}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {bots.length > 1 ? (
          <NativeSelect
            aria-label={t`Bot`}
            value={bot}
            onChange={(event) => setBotId(event.target.value)}
          >
            {bots.map((item) => (
              <NativeSelectOption key={item.id} value={item.id}>
                {item.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
        <Button
          size="sm"
          disabled={busy || (!intelligence && apps.length === 0)}
          onClick={() => (lgpd.remembered ? void send() : setTerm(true))}
        >
          <Trans>Find committee</Trans>
        </Button>
        {intelligence ? (
          <span className="text-xs text-muted-foreground">
            {t`Up to ${committeeCreditsCeiling(people)} credits`}
          </span>
        ) : null}
      </div>
      {failed ? (
        <p role="alert" className="text-[13px] text-destructive">
          <Trans>Couldn't do it. Try again.</Trans>
        </p>
      ) : null}
      <LgpdDialog
        open={term}
        title={<Trans>Before searching for people</Trans>}
        onAgree={async (remember) => {
          await lgpd.accept(remember);
          setTerm(false);
          await send();
        }}
        onCancel={() => setTerm(false)}
      />
    </div>
  );
}
