import type { AccountDetail, Contact } from "@althius/contracts";
import { formatCnpj, PLATFORM_ACTION_CREDITS } from "@althius/contracts";
import { AlthiusMark, Button, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { type ActionBot, accountDisplayName } from "./account-actions";
import { LgpdDialog } from "./lgpd-dialog";

/** An app the person may search with, and whether this workspace has it connected. */
export interface CommitteeConnector {
  id: string;
  name: string;
  connected: boolean;
}

const INTELLIGENCE = "althius";
const MAX_PEOPLE = 10;
const DEFAULT_PEOPLE = 3;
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
      t`Company: ${account.name}`,
      account.legalIdentifier ? t`CNPJ: ${formatCnpj(account.legalIdentifier)}` : null,
      account.domain ? t`Website: ${account.domain}` : null,
      account.segment ? t`Segment: ${account.segment}` : null,
      place ? t`Location: ${place}` : null,
      account.registry?.size ? t`Size: ${account.registry.size}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    const text = [
      t`Find about ${people} people in the buying committee of ${label} and add each one as a suggestion for me to accept or discard. Look for who decides, who influences, and who would champion the purchase inside the company.`,
      t`Prefer a phone number and an e-mail for each person, then their LinkedIn. Do not add anyone already listed below.`,
      intelligence
        ? t`If the people search is unavailable right now, stop and tell me in natural language — do not compensate person by person with connected apps and do not name any supplier.`
        : null,
      apps.length > 0
        ? intelligence
          ? t`Only if people were found, you can also use these connected apps in at most one grouped pass for anything still missing — never one call per person: ${apps.join(", ")}.`
          : t`Use these connected apps to find them: ${apps.join(", ")}.`
        : null,
      facts,
      known.length > 0
        ? [t`Already in the committee:`, ...known.map((line) => `- ${line}`)].join("\n")
        : null,
    ]
      .filter(Boolean)
      .join("\n\n");

    const agentContext = [
      `Account id for every tool call about this account: ${account.id}.`,
      "Add each person with contact_add using that account id so they arrive as suggestions.",
      intelligence
        ? `Start with committee_find: pass that account id, company name "${account.name}", people=${people}, and roles for who would buy what we sell. It asks the user to confirm the cost on a card; call it straight away. If committee_find fails or says the lookup is unavailable, stop and tell the user in natural language that people search is unavailable right now — do not compensate person by person with connected apps and do not name any supplier.`
        : null,
      apps.length > 0
        ? intelligence
          ? `Only if committee_find returned people, use these connected apps in at most one grouped pass for what is still missing — never one app call per person: ${apps.join(", ")}.`
          : `Use these connected apps to find them: ${apps.join(", ")}.`
        : null,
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
        apps: apps.map((app) => app.name),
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
            {app.name}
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
            {t`Up to ${people * PLATFORM_ACTION_CREDITS["enrich.committee_member"]} credits`}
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
