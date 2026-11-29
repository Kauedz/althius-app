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
import {
  Button,
  ChipGroup,
  Input,
  NativeSelect,
  NativeSelectOption,
  SegmentedControl,
} from "@althius/ui-web";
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

/** A provider the workspace may search with, and whether this workspace has it connected. */
export interface CommitteeConnector {
  id: string;
  name: string;
  connected: boolean;
  /** Its saved key stopped being accepted since it was saved: it needs connecting again. */
  rejected?: boolean;
  authKind?: "oauth" | "api_key";
}

export type ByokCommitteeProviderId = "treg" | "kipflow" | "speedio" | "lusha" | "tomba";

export type ByokCommitteeProviderInput =
  | { provider: "treg" | "kipflow" | "lusha"; token: string }
  | { provider: "speedio"; username: string; password: string }
  | { provider: "tomba"; token: string; secret: string };

// Lusha and Tomba connect directly with the workspace's own keys, in a secret field.
const BYOK_PROVIDER_IDS = new Set<string>(["treg", "kipflow", "speedio", "lusha", "tomba"]);

function isByokProvider(id: string): id is ByokCommitteeProviderId {
  return BYOK_PROVIDER_IDS.has(id);
}

const MAX_PEOPLE = 10;
export const DEFAULT_PEOPLE = 3;
const PEOPLE_OPTIONS = Array.from({ length: MAX_PEOPLE }, (_, index) => index + 1);

/** What the bot needs to find the people: connected user providers, what to bring, and what the account already has. */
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
      "Look for who decides, who influences, and who would champion the purchase inside the company. Prefer a phone number and an e-mail for each person, then their LinkedIn. Never use operator treg.to or Apify silently: run strictly through the workspace's connected providers, and before running any Apify actor or paid connector inform the user which actor/provider will be used and its estimated cost.",
      facts,
      known.length > 0
        ? [
            "Already in the committee, do not add them again:",
            ...known.map((line) => `- ${line}`),
          ].join("\n")
        : null,
      appUses.length > 0
        ? `Run committee_find using the workspace's connected providers: ${appUses.join(", ")}.`
        : null,
      publicRecords
        ? "Also confirm the company's public registry data (CNPJ, size, address) and save what matches the company without doubt with account_update. Then call committee_partners with that account id: it records the people listed as the company's partners as suggestions at no cost."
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

/**
 * Asks a bot to find the people of the account's buying committee using the workspace's own connected providers
 * (Apollo, Clay, Hunter, Lusha, Tomba via Composio, or Treg.to, Kipflow and Speedio via workspace BYOK
 * credentials). Never uses operator treg.to or spends platform credits automatically.
 */
export function CommitteeSearch({
  account,
  contacts,
  bots,
  connectors,
  lgpd,
  onAsk,
  onConnect,
  onSaveTregKey,
  onSaveByokProvider,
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
  /** Connects one of the OAuth apps from its own authorization. */
  onConnect?: (id: string, signal: AbortSignal) => Promise<"connected" | "pending" | "aborted">;
  /** Saves the workspace's own Treg.to API key (never logged or echoed back). */
  onSaveTregKey?: (token: string) => Promise<void>;
  /** Saves workspace-scoped BYOK credentials for Treg.to, Kipflow, Speedio, Lusha or Tomba. */
  onSaveByokProvider?: (input: ByokCommitteeProviderInput) => Promise<void>;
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
  const [byokOpen, setByokOpen] = useState<ByokCommitteeProviderId | null>(null);
  const [byokToken, setByokToken] = useState("");
  const [byokUsername, setByokUsername] = useState("");
  const [byokPassword, setByokPassword] = useState("");
  const [byokSaving, setByokSaving] = useState(false);
  const connectAbort = useRef<AbortController | null>(null);
  const lastChoice = useRef<Partial<Record<CommitteeMethodId, CommitteeChoice>>>({});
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
  const hasAnyCommitteeConnector = connectors.some((connector) => connector.connected);
  const rejectedApps = connectors.filter((connector) => connector.rejected);

  function chooseProvider(method: CommitteeMethodId, choice: CommitteeChoice) {
    const next = { ...providers, [method]: choice };
    setProviders(next);
    writeCommitteeProviders(spaceId, next);
  }

  // A search switched off is "none"; switching it back on brings back the provider it had.
  const on = COMMITTEE_METHODS.filter((method) => choiceFor(providers, method.id) !== "none").map(
    (method) => method.id,
  );
  function switchMethods(next: string[]) {
    const updated = { ...providers };
    for (const method of COMMITTEE_METHODS) {
      const choice = choiceFor(providers, method.id);
      if (!next.includes(method.id) && choice !== "none") {
        lastChoice.current[method.id] = choice;
        updated[method.id] = "none";
      } else if (next.includes(method.id) && choice === "none") {
        updated[method.id] =
          lastChoice.current[method.id] ?? (method.id === "public" ? "althius" : "all");
      }
    }
    setProviders(updated);
    writeCommitteeProviders(spaceId, updated);
  }
  function providerName(provider: CommitteeChoice) {
    return provider === "althius" ? "Receita" : (appNames[provider] ?? provider);
  }

  function canSaveByok(provider: ByokCommitteeProviderId): boolean {
    return Boolean(onSaveByokProvider || (provider === "treg" && onSaveTregKey));
  }

  function closeByokForm() {
    setByokOpen(null);
    setByokToken("");
    setByokUsername("");
    setByokPassword("");
  }

  async function connectApp(id: string) {
    if (isByokProvider(id)) {
      setByokToken("");
      setByokUsername("");
      setByokPassword("");
      setByokOpen(id);
      return;
    }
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

  async function saveByok() {
    if (!byokOpen) return;
    setByokSaving(true);
    setFailed(false);
    try {
      if (byokOpen === "speedio" || byokOpen === "tomba") {
        const username = byokUsername.trim();
        const password = byokPassword.trim();
        if (!username || !password || !onSaveByokProvider) return;
        await onSaveByokProvider(
          byokOpen === "speedio"
            ? { provider: "speedio", username, password }
            : { provider: "tomba", token: username, secret: password },
        );
      } else {
        const clean = byokToken.trim();
        if (!clean) return;
        if (onSaveByokProvider) {
          await onSaveByokProvider({ provider: byokOpen, token: clean });
        } else if (byokOpen === "treg" && onSaveTregKey) {
          await onSaveTregKey(clean);
        } else {
          return;
        }
      }
      closeByokForm();
    } catch {
      setFailed(true);
    } finally {
      setByokSaving(false);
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

  const byokDisplayName = byokOpen ? (appNames[byokOpen] ?? byokOpen) : "";
  const canSubmitByok =
    byokOpen === "speedio" || byokOpen === "tomba"
      ? Boolean(byokUsername.trim() && byokPassword.trim())
      : Boolean(byokToken.trim());

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
      <ChipGroup
        label={t`Where to look`}
        options={COMMITTEE_METHODS.map((method) => ({
          value: method.id,
          label: methodText(method.id).title,
          title: methodText(method.id).about,
        }))}
        value={on}
        onValueChange={switchMethods}
      />
      {!hasAnyCommitteeConnector ? (
        <p className="text-xs text-muted-foreground" data-testid="committee-no-connectors">
          <Trans>
            Connect a provider (Apollo, Clay, Hunter, Lusha, Tomba or your Treg.to, Kipflow or
            Speedio credentials) to enrich the buying committee on your own account.
          </Trans>
        </p>
      ) : null}
      {rejectedApps.map((app) => (
        <p
          key={app.id}
          role="status"
          data-testid={`committee-key-rejected-${app.id}`}
          className="text-xs text-destructive"
        >
          {t`${app.name} stopped accepting its key. Connect it again.`}
        </p>
      ))}
      {on.length > 0 ? (
        <ul className="m-0 flex list-none flex-col rounded-lg border border-border p-0">
          {COMMITTEE_METHODS.filter((method) => on.includes(method.id)).map((method) => {
            const choice = choiceFor(providers, method.id);
            const missing = choice !== "all" && choice !== "althius" && !connected.has(choice);
            const name = providerName(choice);
            const title = methodText(method.id).title;
            const choiceIsByok = isByokProvider(choice);
            const canConnectMissing =
              missing && (choiceIsByok ? canSaveByok(choice) : Boolean(onConnect));
            return (
              <li
                key={method.id}
                data-method={method.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-border px-3 py-2 first:border-t-0"
              >
                <span className="text-sm font-medium">{title}</span>
                {method.providers.length === 1 ? (
                  <span className="text-xs text-muted-foreground">
                    {providerName(method.providers[0] as CommitteeChoice)}
                  </span>
                ) : (
                  <span className="flex flex-wrap items-center gap-2.5">
                    {canConnectMissing ? (
                      <button
                        type="button"
                        disabled={connecting === choice}
                        onClick={() => void connectApp(choice)}
                        className="text-xs text-foreground underline underline-offset-2 disabled:no-underline disabled:text-muted-foreground"
                      >
                        {connecting === choice ? (
                          <Trans>Connecting…</Trans>
                        ) : rejectedApps.some((app) => app.id === choice) ? (
                          <Trans>Connect again</Trans>
                        ) : choice === "speedio" ? (
                          <Trans>Connect with credentials</Trans>
                        ) : choiceIsByok ? (
                          <Trans>Connect with API key</Trans>
                        ) : (
                          t`Connect ${name}`
                        )}
                      </button>
                    ) : null}
                    <SegmentedControl
                      label={t`Provider for ${title}`}
                      value={choice}
                      onValueChange={(next) => chooseProvider(method.id, next as CommitteeChoice)}
                      options={[
                        ...method.providers.map((provider) => ({
                          value: provider,
                          label: providerName(provider),
                          ...(provider === "althius"
                            ? {}
                            : {
                                icon: (
                                  <ConnectorMark
                                    name={providerName(provider)}
                                    slug={provider}
                                    size={16}
                                  />
                                ),
                              }),
                          muted: provider !== "althius" && !connected.has(provider),
                        })),
                        ...(method.combine ? [{ value: "all", label: t`All` }] : []),
                      ]}
                    />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {byokOpen && canSaveByok(byokOpen) ? (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/40 p-2.5"
          data-testid={
            byokOpen === "treg" ? "treg-api-key-form" : `byok-credentials-form-${byokOpen}`
          }
        >
          {byokOpen === "tomba" ? (
            <>
              <Input
                type="password"
                autoComplete="off"
                value={byokUsername}
                onChange={(event) => setByokUsername(event.target.value)}
                placeholder={t`Chave de API do Tomba`}
                aria-label={t`Chave de API do Tomba`}
                className="min-w-40 flex-1"
              />
              <Input
                type="password"
                autoComplete="off"
                value={byokPassword}
                onChange={(event) => setByokPassword(event.target.value)}
                placeholder={t`Segredo do Tomba`}
                aria-label={t`Segredo do Tomba`}
                className="min-w-40 flex-1"
              />
            </>
          ) : byokOpen === "speedio" ? (
            <>
              <Input
                type="text"
                autoComplete="off"
                value={byokUsername}
                onChange={(event) => setByokUsername(event.target.value)}
                placeholder={t`${byokDisplayName} username`}
                aria-label={t`${byokDisplayName} username`}
                className="min-w-40 flex-1"
              />
              <Input
                type="password"
                autoComplete="off"
                value={byokPassword}
                onChange={(event) => setByokPassword(event.target.value)}
                placeholder={t`${byokDisplayName} password`}
                aria-label={t`${byokDisplayName} password`}
                className="min-w-40 flex-1"
              />
            </>
          ) : (
            <Input
              type="password"
              autoComplete="off"
              value={byokToken}
              onChange={(event) => setByokToken(event.target.value)}
              placeholder={t`${byokDisplayName} API key`}
              aria-label={t`${byokDisplayName} API key`}
              className="min-w-48 flex-1"
            />
          )}
          <Button size="sm" disabled={byokSaving || !canSubmitByok} onClick={() => void saveByok()}>
            {byokSaving ? <Trans>Verifying…</Trans> : <Trans>Save key</Trans>}
          </Button>
          <Button size="sm" variant="ghost" disabled={byokSaving} onClick={closeByokForm}>
            <Trans>Cancel</Trans>
          </Button>
        </div>
      ) : null}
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
