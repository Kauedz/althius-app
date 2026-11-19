import type {
  AccountDetail,
  CommitteeEnrichmentRequest,
  CommitteeProviders,
  Contact,
} from "@althius/contracts";
import {
  COMMITTEE_ENRICHMENT_REQUEST_VERSION,
  committeeCreditsForProviders,
  formatCnpj,
} from "@althius/contracts";
import { AlthiusMark, Button, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { ConnectorMark } from "../../components/scribble/connector-mark";
import type {
  CommitteeChoice,
  CommitteeMethodId,
  CommitteeProviderId,
} from "../../lib/accounts/committee-methods";
import {
  COMMITTEE_METHODS,
  choiceFor,
  chosenCommitteeProviders,
  readCommitteeProviders,
  writeCommitteeProviders,
} from "../../lib/accounts/committee-methods";
import type { ActionBot } from "./account-actions";
import { accountDisplayName } from "./account-actions";
import { LgpdDialog } from "./lgpd-dialog";

/** An app the person may search with, and whether this workspace has it connected. */
export interface CommitteeConnector {
  id: string;
  name: string;
  connected: boolean;
}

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
    chosen: Record<CommitteeMethodId, CommitteeProviderId[]>;
    appNames: Record<string, string>;
  }) => {
    const { account, contacts, people, chosen, appNames } = input;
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

    // The platform's intelligence finds the people; the connected apps fill in what it left missing.
    const wantEmail = chosen.emails.includes("althius");
    const wantPhone = chosen.phones.includes("althius");
    const intelligence = chosen.profiles.includes("althius") || wantEmail || wantPhone;
    // What the platform's own search brings besides the profile: only what was left switched on.
    const include = [wantEmail ? "email" : null, wantPhone ? "phone" : null].filter(Boolean);
    const publicRecords = chosen.public.includes("althius");
    const apps = [
      ...new Set(
        [...chosen.profiles, ...chosen.emails, ...chosen.phones].filter(
          (provider) => provider !== "althius",
        ),
      ),
    ];
    const appUses = apps.map((app) => {
      const uses = [
        chosen.profiles.includes(app) ? "people and their roles" : null,
        chosen.emails.includes(app) ? "work e-mails" : null,
        chosen.phones.includes(app) ? "phones" : null,
      ].filter(Boolean);
      return `${appNames[app] ?? app} (${uses.join(", ")})`;
    });

    const text = t`Find about ${people} people in the buying committee of ${label}.`;

    const agentContext = [
      `Account id for every tool call about this account: ${account.id}.`,
      "Look for who decides, who influences, and who would champion the purchase inside the company. Prefer a phone number and an e-mail for each person, then their LinkedIn. People you find with connected apps are added with contact_add using that account id so they arrive as suggestions for the user to accept or discard.",
      facts,
      known.length > 0
        ? [
            "Already in the committee, do not add them again:",
            ...known.map((line) => `- ${line}`),
          ].join("\n")
        : null,
      intelligence
        ? `Start with committee_find: pass that account id, company name "${account.name}", people=${people}, include=${JSON.stringify(include)}, and roles for who would buy what we sell. It asks the user to confirm the cost on a card; call it straight away. Follow the guidance in the committee_find result. The people it returns are already recorded in the account as suggestions: do not add them again, and use contact_add with their name and committeeRole only to place one in the committee. If it returns no people, tell the user in natural language in the language the user writes in what was tried and give the company LinkedIn page if the result has one. Do not name any supplier and do not search person by person with connected apps.`
        : null,
      appUses.length > 0
        ? intelligence
          ? `Only if committee_find returned people, use these connected apps in at most one grouped pass for what is still missing — never one app call per person: ${appUses.join(", ")}.`
          : `Use these connected apps to find them, in at most one grouped pass: ${appUses.join(", ")}.`
        : null,
      publicRecords
        ? "Also confirm the company's public registry data (CNPJ, size, address) and save what matches the company without doubt with account_update. If it could belong to another company of the same name, leave it empty and say it is still to be confirmed. Then call committee_partners with that account id: it records the people listed as the company's partners as suggestions, with their qualification and no cost; if the account has no CNPJ it says so, and you confirm the CNPJ first. Follow its next step: offer to look for the partners' e-mail and phone, and wait for the person's yes. Say plainly when no person is listed, and do not add those people again. Do not name any source."
        : null,
      "Do not repeat these instructions, the company data or the list of known people in your reply; answer briefly in the language the user writes in with what you found.",
    ]
      .filter(Boolean)
      .join("\n");

    return { text, agentContext };
  };
}

/** One line each: what the method does, for someone who has never used it. */
function useMethodText() {
  const { t } = useLingui();
  return (id: CommitteeMethodId) => {
    switch (id) {
      case "profiles":
        return {
          title: t`Professional profiles`,
          about: t`Who decides, influences and champions the purchase, with their role and LinkedIn.`,
        };
      case "emails":
        return { title: t`Email finder`, about: t`Each person's work e-mail.` };
      case "public":
        return {
          title: t`Public records`,
          about: t`Confirms the company's CNPJ, size and address, and lists its partners.`,
        };
      case "phones":
        return { title: t`Phone finder`, about: t`Each person's phone.` };
    }
  };
}

/** One mutually exclusive choice: the Althius mark, an app's logo, or a plain label for combining and skipping. */
function ProviderChip({
  provider,
  name,
  on,
  connected,
  connecting,
  onToggle,
  onConnect,
}: {
  provider: CommitteeChoice;
  name: string;
  on: boolean;
  connected: boolean;
  connecting: boolean;
  onToggle: () => void;
  onConnect?: (() => void) | undefined;
}) {
  const { t } = useLingui();
  const external = provider !== "althius" && provider !== "all" && provider !== "none";
  return (
    <span className="inline-flex items-center gap-1.5">
      <Button
        size="xs"
        variant="outline"
        aria-pressed={on}
        disabled={!connected}
        title={connected ? t`Connected` : t`Not connected`}
        className={on ? "border-foreground/25 bg-foreground/[0.07] text-foreground" : undefined}
        onClick={onToggle}
      >
        {provider === "althius" || provider === "all" ? (
          <AlthiusMark aria-hidden="true" className="h-3" />
        ) : external ? (
          <ConnectorMark name={name} slug={provider} size={14} />
        ) : null}
        {name}
        {external ? (
          <span className="text-[10px] text-muted-foreground">{t`no credits`}</span>
        ) : null}
      </Button>
      {connected || !onConnect ? null : (
        <button
          type="button"
          disabled={connecting}
          onClick={onConnect}
          className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:no-underline"
          aria-label={t`Connect ${name}`}
        >
          {connecting ? <Trans>Connecting…</Trans> : <Trans>Connect</Trans>}
        </button>
      )}
    </span>
  );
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
  onConnect,
}: {
  account: AccountDetail;
  contacts: Contact[];
  bots: ActionBot[];
  connectors: CommitteeConnector[];
  lgpd: { remembered: boolean; accept(remember: boolean): Promise<void> };
  onAsk: (
    botId: string,
    text: string,
    agentContext?: string,
    request?: CommitteeEnrichmentRequest,
  ) => Promise<void>;
  /** Connects one of the apps from its own authorization; without it the chip only says it is not connected. */
  onConnect?: (id: string, signal: AbortSignal) => Promise<"connected" | "pending" | "aborted">;
}) {
  const { t } = useLingui();
  const methodText = useMethodText();
  const requestParts = useRequestParts();
  const spaceId = account.spaceId ?? "default";
  const [providers, setProviders] = useState<CommitteeProviders>(() =>
    readCommitteeProviders(spaceId),
  );
  const [people, setPeople] = useState(DEFAULT_PEOPLE);
  const [botId, setBotId] = useState("");
  const [term, setTerm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [connecting, setConnecting] = useState<string | null>(null);
  const connectAbort = useRef<AbortController | null>(null);
  // Leaving the screen ends the wait for an authorization nobody is looking at.
  useEffect(() => () => connectAbort.current?.abort(), []);
  const bot = botId || bots[0]?.id;
  if (!bot) return null;

  const connected = new Set(connectors.filter((app) => app.connected).map((app) => app.id));
  const appNames = Object.fromEntries(connectors.map((app) => [app.id, app.name]));
  const chosen = chosenCommitteeProviders(providers, connected);
  const anything = Object.values(chosen).some((list) => list.length > 0);
  const credits = committeeCreditsForProviders(people, providers);
  const usesCredits = credits > 0;
  const usesExternal = Object.values(chosen).some((list) =>
    list.some((provider) => provider !== "althius"),
  );

  function chooseProvider(method: CommitteeMethodId, choice: CommitteeChoice) {
    const next = { ...providers, [method]: choice };
    setProviders(next);
    writeCommitteeProviders(spaceId, next);
  }

  async function connectApp(id: string) {
    if (!onConnect) return;
    connectAbort.current?.abort();
    const controller = new AbortController();
    connectAbort.current = controller;
    setConnecting(id);
    setFailed(false);
    try {
      await onConnect(id, controller.signal);
    } catch {
      setFailed(true);
    } finally {
      if (connectAbort.current === controller) setConnecting(null);
    }
  }

  async function send() {
    setBusy(true);
    setFailed(false);
    try {
      const { text, agentContext } = requestParts({
        account,
        contacts,
        people,
        chosen,
        appNames,
      });
      const request: CommitteeEnrichmentRequest = {
        version: COMMITTEE_ENRICHMENT_REQUEST_VERSION,
        people,
        // Every capability is spelled out, so the server never has to guess a default.
        providers: Object.fromEntries(
          COMMITTEE_METHODS.map((method) => [method.id, choiceFor(providers, method.id)]),
        ) as CommitteeProviders,
      };
      await onAsk(bot as string, text, agentContext, request);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
      <ul aria-label={t`Where to look`} className="m-0 flex list-none flex-col gap-2.5 p-0">
        {COMMITTEE_METHODS.map((method) => {
          const text = methodText(method.id);
          const chips: Array<{ id: CommitteeChoice; name: string }> = [
            ...method.providers.map((provider) => ({
              id: provider as CommitteeChoice,
              name:
                provider === "althius" ? t`Althius Intelligence` : (appNames[provider] ?? provider),
            })),
            ...(method.combine ? [{ id: "all" as const, name: t`Combine all` }] : []),
            { id: "none" as const, name: t`Skip` },
          ];
          return (
            <li
              key={method.id}
              data-method={method.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5"
            >
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-medium">{text.title}</span>
                <span className="text-xs text-muted-foreground">{text.about}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                {chips.map((chip) => (
                  <ProviderChip
                    key={chip.id}
                    provider={chip.id}
                    name={chip.name}
                    on={choiceFor(providers, method.id) === chip.id}
                    connected={
                      chip.id === "althius" ||
                      chip.id === "all" ||
                      chip.id === "none" ||
                      connected.has(chip.id)
                    }
                    connecting={connecting === chip.id}
                    onConnect={onConnect ? () => void connectApp(chip.id) : undefined}
                    onToggle={() => chooseProvider(method.id, chip.id)}
                  />
                ))}
              </span>
            </li>
          );
        })}
      </ul>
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
          disabled={busy || !anything}
          onClick={() => (lgpd.remembered ? void send() : setTerm(true))}
        >
          <Trans>Find committee</Trans>
        </Button>
        {usesCredits ? (
          <span className="text-xs text-muted-foreground">{t`Reserves ${credits} credits`}</span>
        ) : null}
        {usesExternal ? (
          <span className="text-xs text-muted-foreground">{t`External providers: no credits`}</span>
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
