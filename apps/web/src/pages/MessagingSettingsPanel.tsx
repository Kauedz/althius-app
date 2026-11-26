import type {
  MessagingChannelMembership,
  MessagingInstallationsStatus,
  SenderPurpose,
  SequenceChannel,
} from "@althius/contracts";
import { BOT_ALREADY_LINKED } from "@althius/contracts";
import { isRetryableError, messagingConnectOptions } from "@althius/core";
import { fetchFresh, writeSaved } from "@althius/core/query";
import { Button, Input, NativeSelect, NativeSelectOption, Spinner } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { FormEvent, ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";

import { SettingsGroup, SettingsRow } from "../components/SettingsRows";
import { providerLabel } from "../lib/messaging";
import { useSpaceQueries } from "../lib/query";
import { rpc } from "../lib/rpc";
import { errorCode } from "../lib/user-error";
import { ExternalConversationSettings } from "./ExternalConversationSettings";
import { BridgeConnectDialog } from "./sequences/bridge-connect-dialog";

const LINK_POLL_MS = 3_000;
const LINE: SenderPurpose = "bot_line";
const NO_INSTALLATIONS: MessagingInstallationsStatus = { available: false, installations: [] };

function Row({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 text-[14px] text-foreground/75">
      <span className="min-w-0 truncate">{children}</span>
      <span className="flex shrink-0 gap-2">{actions}</span>
    </li>
  );
}

function Meta({ children }: { children: ReactNode }) {
  return <span className="ml-2 text-[12px] text-muted-foreground/70">{children}</span>;
}

export function MessagingSettingsPanel() {
  const { t } = useLingui();
  const [settingsConversationId, setSettingsConversationId] = useState<string | null>(null);
  const [selectedBotId, setSelectedBotId] = useState("");
  const [linkRequest, setLinkRequest] = useState<{
    code: string;
    expiresAt: string;
    botId: string;
    provider: string;
  } | null>(null);
  const [isLinking, setIsLinking] = useState(false);
  // The link that just worked, so the screen says so instead of only closing the code.
  const [justLinked, setJustLinked] = useState<{ provider: string; botId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settingUpTelegram, setSettingUpTelegram] = useState(false);
  const [telegramToken, setTelegramToken] = useState("");
  const [telegramFailed, setTelegramFailed] = useState(false);
  const [savingTelegram, setSavingTelegram] = useState(false);
  const [connectingLine, setConnectingLine] = useState(false);

  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const statusOptions = queries.messaging.status.queryOptions();
  const channelsOptions = queries.messaging.channels.list.queryOptions();
  const connectionsOptions = queries.messaging.connections.list.queryOptions();
  const botsOptions = queries.bots.list.queryOptions();
  const spacesOptions = queries.spaces.list.queryOptions();
  const installationsOptions = queries.messaging.installations.list.queryOptions();
  const telegramSetupOptions = queries.messaging.telegramSetup.get.queryOptions();
  const whatsappLineOptions = queries.messaging.whatsappLine.get.queryOptions();
  const statusQuery = useQuery(statusOptions);
  const channelsQuery = useQuery(channelsOptions);
  const connectionsQuery = useQuery(connectionsOptions);
  const botsQuery = useQuery(botsOptions);
  const spacesQuery = useQuery(spacesOptions);
  const installationsQuery = useQuery(installationsOptions);
  const telegramSetupQuery = useQuery(telegramSetupOptions);
  const canSetUpTelegram = telegramSetupQuery.data?.canConfigure ?? false;
  const whatsappLineQuery = useQuery(whatsappLineOptions);
  const canSetUpLine = whatsappLineQuery.data?.canConfigure ?? false;
  const lineConnected = whatsappLineQuery.data?.connected ?? false;
  // The number people message to talk to their bot is connected through the bridge, by an admin, with its QR code.
  const lineBridge = useMemo(
    () => ({
      start: (channel: SequenceChannel) =>
        rpc.senderAccounts.matrixStart({ channel, acceptedRisk: true as const, purpose: LINE }),
      submit: (
        channel: SequenceChannel,
        loginId: string,
        stepId: string,
        values: Record<string, string>,
      ) => rpc.senderAccounts.matrixSubmit({ channel, loginId, stepId, values, purpose: LINE }),
      wait: (channel: SequenceChannel, loginId: string, stepId: string) =>
        rpc.senderAccounts.matrixWait({ channel, loginId, stepId, purpose: LINE }),
      cancel: async (channel: SequenceChannel, loginId: string) => {
        await rpc.senderAccounts.matrixCancel({ channel, loginId, purpose: LINE });
      },
    }),
    [],
  );
  const status = statusQuery.data ?? null;
  const channels = channelsQuery.data ?? [];
  const connections = connectionsQuery.data ?? [];
  const bots = botsQuery.data ?? [];
  const externalConversations = spacesQuery.data?.current.externalConversations ?? [];
  const installationStatus = installationsQuery.data ?? NO_INSTALLATIONS;
  // A failed refresh is shown even over cached settings.
  const loadFailed = [
    statusQuery,
    channelsQuery,
    connectionsQuery,
    botsQuery,
    spacesQuery,
    installationsQuery,
  ].some((query) => query.isError);
  const shownError = error ?? (loadFailed ? t`Couldn't load messaging settings` : null);

  /** Reads everything again with requests sent after a change. */
  async function refresh() {
    await Promise.all([
      fetchFresh(queryClient, statusOptions),
      fetchFresh(queryClient, channelsOptions),
      fetchFresh(queryClient, connectionsOptions),
      fetchFresh(queryClient, botsOptions),
      fetchFresh(queryClient, spacesOptions),
      fetchFresh(queryClient, installationsOptions),
      fetchFresh(queryClient, telegramSetupOptions),
      fetchFresh(queryClient, whatsappLineOptions),
    ]);
  }

  async function saveTelegram(event: FormEvent) {
    event.preventDefault();
    setSavingTelegram(true);
    setTelegramFailed(false);
    try {
      await rpc.messaging.telegramSetup.save({ token: telegramToken.trim() });
      setTelegramToken("");
      setSettingUpTelegram(false);
      await refresh();
    } catch {
      setTelegramFailed(true);
    } finally {
      setSavingTelegram(false);
    }
  }

  // Linking completes in the chat app: watch for a new or reassigned identity.
  useEffect(() => {
    if (!linkRequest) return;
    const known = new Map(status?.identities.map((identity) => [identity.id, identity.botId]));
    let active = true;
    let poll: number;
    const expire = window.setTimeout(
      () => {
        active = false;
        window.clearTimeout(poll);
        setLinkRequest(null);
      },
      Math.max(0, Date.parse(linkRequest.expiresAt) - Date.now()),
    );
    async function pollStatus() {
      try {
        const next = await rpc.messaging.status();
        if (!active) return;
        if (
          next.identities.some(
            (identity) =>
              identity.provider === linkRequest?.provider &&
              identity.botId === linkRequest?.botId &&
              known.get(identity.id) !== identity.botId,
          )
        ) {
          active = false;
          window.clearTimeout(expire);
          await writeSaved(queryClient, statusOptions.queryKey, () => next);
          if (linkRequest)
            setJustLinked({ provider: linkRequest.provider, botId: linkRequest.botId });
          setLinkRequest(null);
          await refresh();
        }
      } catch (error) {
        // A transient failure can be retried while the code is valid.
        if (!isRetryableError(error)) active = false;
      } finally {
        if (active) poll = window.setTimeout(() => void pollStatus(), LINK_POLL_MS);
      }
    }
    poll = window.setTimeout(() => void pollStatus(), LINK_POLL_MS);
    return () => {
      active = false;
      window.clearTimeout(poll);
      window.clearTimeout(expire);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkRequest]);

  async function act(action: () => Promise<unknown>) {
    setError(null);
    // A displayed code must always match the current selection and link
    // state; the link action re-sets it after issuing.
    setLinkRequest(null);
    try {
      await action();
      await refresh();
    } catch (error) {
      setError(
        errorCode(error) === BOT_ALREADY_LINKED
          ? t`This bot already talks to you on another chat app. Disconnect it there, or pick another bot.`
          : t`Couldn't update messaging settings`,
      );
    }
  }

  useEffect(() => {
    // A failed read shows through the queries' error.
    const onFocus = () => void refresh().catch(() => undefined);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  // A selection archived elsewhere drops out of the list; fall back to the first bot.
  const linkBotId = bots.find((bot) => bot.id === selectedBotId)?.id ?? bots[0]?.id ?? "";
  const botName = (botId: string) => bots.find((bot) => bot.id === botId)?.name;
  // Only meaningful once a second chat app is linked: the same group can then
  // hold two of the caller's memberships, one per agent.
  const agentByIdentity = new Map(status?.identities.map((i) => [i.id, i.botName]) ?? []);
  function channelMeta(channel: MessagingChannelMembership): string {
    return [
      providerLabel(channel.provider),
      agentByIdentity.size > 1 ? agentByIdentity.get(channel.identityId) : undefined,
    ]
      .filter(Boolean)
      .join(", ");
  }

  const connectOptions = messagingConnectOptions(
    (status?.providers ?? []).filter(
      (provider) => provider !== "slack" || installationsQuery.isSuccess,
    ),
    installationsQuery.isSuccess && installationStatus.available,
  );
  const slackInstall = connectOptions.some(({ method }) => method === "install");
  const linkOptions = connectOptions.filter(({ method }) => method === "link");
  // Telegram and WhatsApp always have a row, so a missing set-up shows instead of the section being absent.
  const chatApps = [
    ...new Set([
      "telegram",
      "whatsapp",
      ...linkOptions.map(({ provider }) => provider),
      ...(status?.identities ?? []).map((identity) => identity.provider),
    ]),
  ];
  const slackInstallations = installationStatus.installations.filter(
    (installation) => installation.provider === "slack",
  );
  // A teammate's workspace: DMs link to a bot of the member's own choosing.
  const memberLink =
    Boolean(installationStatus.personalLinkAvailable) &&
    Boolean(status?.providers.includes("slack"));
  const invitedChannels = channels.filter((channel) => channel.status === "invited");
  const incomingConnections = connections.filter(
    (connection) => connection.status === "pending" && connection.incoming,
  );
  const joinedChannels = channels.filter((channel) => channel.status === "approved");
  const otherConnections = connections.filter(
    (connection) =>
      connection.status === "approved" || (connection.status === "pending" && !connection.incoming),
  );
  const hasRequests = invitedChannels.length > 0 || incomingConnections.length > 0;
  const hasConversations =
    joinedChannels.length > 0 || otherConnections.length > 0 || externalConversations.length > 0;

  const linkCode = linkRequest?.code;
  const linkApp = linkRequest ? providerLabel(linkRequest.provider) : "";
  const linkAddress = linkRequest ? status?.addresses?.[linkRequest.provider] : undefined;
  const botUsername =
    linkRequest?.provider.startsWith("telegram") && linkAddress
      ? linkAddress.replace(/^@/, "")
      : undefined;
  const telegramDeepLink =
    botUsername && linkCode ? `https://t.me/${botUsername}?start=${linkCode}` : null;
  // WhatsApp opens on the line's chat with the code already typed.
  const lineNumber =
    linkRequest?.provider === "whatsapp" && linkAddress ? linkAddress.replace(/\D/g, "") : "";
  const appDeepLink =
    telegramDeepLink ??
    (lineNumber && linkCode
      ? `https://wa.me/${lineNumber}?text=${encodeURIComponent(linkCode)}`
      : null);

  const resolveSpaceName = (botId: string): string | undefined => {
    const bot = bots.find((candidate) => candidate.id === botId);
    if (bot && "spaceId" in bot && typeof (bot as { spaceId?: unknown }).spaceId === "string") {
      const spaceId = (bot as { spaceId: string }).spaceId;
      const space =
        spacesQuery.data?.spaces?.find((s) => s.id === spaceId) ??
        (spacesQuery.data?.current?.id === spaceId ? spacesQuery.data.current : null);
      if (space && "name" in space && typeof space.name === "string") return space.name;
    }
    const current = spacesQuery.data?.current;
    if (current && "name" in current && typeof current.name === "string") return current.name;
    return undefined;
  };

  function startLink(provider: string, botId: string) {
    setJustLinked(null);
    setIsLinking(true);
    // Telegram opens on its own: the window is taken on the click and pointed at the link once it exists.
    const telegramAddress = provider.startsWith("telegram")
      ? status?.addresses?.[provider]
      : undefined;
    const popup = telegramAddress ? window.open("about:blank", "althius-telegram-link") : null;
    if (popup) popup.opener = null;
    void act(async () => {
      try {
        const issued = await rpc.messaging.link.start({ botId });
        setLinkRequest({ ...issued, botId, provider });
        if (popup && telegramAddress) {
          popup.location.href = `https://t.me/${telegramAddress.replace(/^@/, "")}?start=${issued.code}`;
        }
      } catch (error) {
        popup?.close();
        throw error;
      } finally {
        setIsLinking(false);
      }
    });
  }

  function installSlack() {
    const popup = window.open("about:blank", "althius-slack-install");
    if (popup) popup.opener = null;
    void act(async () => {
      try {
        const { url } = await rpc.messaging.installations.start({});
        if (popup) popup.location.href = url;
        else window.location.assign(url);
      } catch (error) {
        popup?.close();
        throw error;
      }
    });
  }

  const botPicker =
    bots.length > 1 ? (
      <NativeSelect
        aria-label={t`Bot`}
        value={linkBotId}
        onChange={(event) => {
          setSelectedBotId(event.target.value);
          setLinkRequest(null);
          setJustLinked(null);
        }}
      >
        {bots.map((bot) => {
          // A bot talks on one chat app only: the ones already taken say where.
          const taken = status?.identities.find((identity) => identity.botId === bot.id);
          return (
            <NativeSelectOption key={bot.id} value={bot.id}>
              {taken ? `${bot.name} · ${providerLabel(taken.provider)}` : bot.name}
            </NativeSelectOption>
          );
        })}
      </NativeSelect>
    ) : null;

  const memberLinkControls = (
    <>
      {botPicker}
      <Button
        size="sm"
        variant="ghost"
        disabled={!linkBotId}
        onClick={() => startLink("slack", linkBotId)}
      >
        <Trans>Link DMs</Trans>
      </Button>
    </>
  );

  const respondButtons = (respond: (accept: boolean) => Promise<unknown>) => (
    <>
      <Button size="sm" onClick={() => void act(() => respond(true))}>
        <Trans>Approve</Trans>
      </Button>
      <Button size="sm" variant="secondary" onClick={() => void act(() => respond(false))}>
        <Trans>Decline</Trans>
      </Button>
    </>
  );

  if (statusQuery.isLoading && !status) {
    return (
      <div
        data-testid="messaging-settings"
        className="flex items-center gap-2 text-[13px] text-muted-foreground"
      >
        <Spinner aria-hidden className="size-4" />
        <Trans>Loading messaging settings…</Trans>
      </div>
    );
  }

  return (
    <div data-testid="messaging-settings" className="space-y-8">
      {shownError ? (
        <div
          className="flex items-center gap-3 text-[13px] text-destructive"
          data-testid="messaging-error"
        >
          <p>{shownError}</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setError(null);
              void refresh();
            }}
          >
            <Trans>Try again</Trans>
          </Button>
        </div>
      ) : null}

      {hasRequests ? (
        <section>
          <h3 className="text-[13px] font-medium text-muted-foreground">
            <Trans>Requests</Trans>
          </h3>
          <ul className="mt-3 space-y-3">
            {invitedChannels.map((channel) => (
              <Row
                key={channel.id}
                actions={respondButtons((accept) =>
                  rpc.messaging.channels.respond({ membershipId: channel.id, accept }),
                )}
              >
                {channel.name ?? t`Group`}
                <Meta>{channelMeta(channel)}</Meta>
              </Row>
            ))}
            {incomingConnections.map((connection) => (
              <Row
                key={connection.id}
                actions={respondButtons((accept) =>
                  rpc.messaging.connections.respond({ connectionId: connection.id, accept }),
                )}
              >
                {connection.peerOwnerLabel}
                {"'s "}
                {connection.peerBotName}
              </Row>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Saved workspaces stay listed even when a refresh fails. */}
      {slackInstall || slackInstallations.length ? (
        <SettingsGroup data-testid="messaging-slack">
          {slackInstallations.length === 0 ? (
            <SettingsRow
              label={
                <>
                  <p>{providerLabel("slack")}</p>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">
                    <Trans>Chat with your bot from Slack.</Trans>
                  </p>
                </>
              }
              control={
                <>
                  {memberLink ? memberLinkControls : null}
                  <Button size="sm" variant="outline" onClick={installSlack}>
                    <Trans>Connect</Trans>
                  </Button>
                </>
              }
            />
          ) : (
            slackInstallations.map((installation) => (
              <SettingsRow
                key={installation.id}
                label={
                  <>
                    <p>{providerLabel("slack")}</p>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">
                      {[
                        installation.workspaceName,
                        installation.botName ?? botName(installation.botId),
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  </>
                }
                control={
                  <>
                    {status?.providers.includes(installation.provider) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => startLink(installation.provider, installation.botId)}
                      >
                        <Trans>Link DMs</Trans>
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void act(() => rpc.messaging.installations.remove({ id: installation.id }))
                      }
                    >
                      <Trans>Disconnect</Trans>
                    </Button>
                  </>
                }
              />
            ))
          )}
          {memberLink && slackInstallations.length ? (
            <SettingsRow label={<p>{providerLabel("slack")}</p>} control={memberLinkControls} />
          ) : null}
          {slackInstall && slackInstallations.length ? (
            <button
              type="button"
              onClick={installSlack}
              className="flex w-full items-center gap-2 rounded-b-xl px-4 py-3 text-start text-[14px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <PlusIcon className="size-4" aria-hidden />
              <Trans>Add workspace</Trans>
            </button>
          ) : null}
        </SettingsGroup>
      ) : null}

      <WorkspaceTelegramSetup onChanged={() => void refresh()} />

      <section>
        {memberLink || !botPicker ? null : <div className="mb-3">{botPicker}</div>}
        <SettingsGroup data-testid="messaging-apps">
          {chatApps.flatMap((provider) => {
            // The rows are the selected bot's; a link of a bot this list does not hold (another space's) still shows.
            const linked = (status?.identities ?? []).filter(
              (identity) =>
                identity.provider === provider &&
                (identity.botId === linkBotId || !bots.some((bot) => bot.id === identity.botId)),
            );
            const canLink = linkOptions.some((option) => option.provider === provider);
            const rows = linked.map((identity) => (
              <SettingsRow
                key={identity.id}
                label={
                  <>
                    <p>{providerLabel(provider)}</p>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">
                      {[identity.address, identity.botName, resolveSpaceName(identity.botId)]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  </>
                }
                control={
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void act(() => rpc.messaging.identities.unlink({ identityId: identity.id }))
                    }
                  >
                    <Trans>Disconnect</Trans>
                  </Button>
                }
              />
            ));
            const boundToSelection = linked.some((identity) => identity.botId === linkBotId);
            // One chat app per bot: the selected bot may already talk somewhere else.
            const takenElsewhere = (status?.identities ?? []).find(
              (identity) => identity.botId === linkBotId && identity.provider !== provider,
            );
            if (canLink && !boundToSelection) {
              const botLabel = botName(linkBotId) ?? "";
              const takenApp = takenElsewhere ? providerLabel(takenElsewhere.provider) : "";
              rows.push(
                <SettingsRow
                  key={`${provider}-connect`}
                  label={
                    <>
                      <p>{providerLabel(provider)}</p>
                      <p className="mt-0.5 text-[13px] text-muted-foreground">
                        {takenElsewhere ? (
                          t`${botLabel} already talks on ${takenApp}. Pick another bot.`
                        ) : (
                          <Trans>Not connected</Trans>
                        )}
                      </p>
                    </>
                  }
                  control={
                    <>
                      {provider === "whatsapp" && canSetUpLine && lineConnected ? (
                        // The bots' number can be swapped for another one, scanned again.
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void act(async () => {
                              await rpc.messaging.whatsappLine.remove();
                              setConnectingLine(true);
                            })
                          }
                        >
                          <Trans>Change the bots' number</Trans>
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!linkBotId || isLinking || Boolean(takenElsewhere)}
                        onClick={() => startLink(provider, linkBotId)}
                      >
                        <Trans>Connect</Trans>
                      </Button>
                    </>
                  }
                />,
              );
            }
            if (!canLink && linked.length === 0) {
              rows.push(
                <SettingsRow
                  key={`${provider}-unavailable`}
                  label={
                    <>
                      <p>{providerLabel(provider)}</p>
                      <p className="mt-0.5 text-[13px] text-muted-foreground">
                        <Trans>Not set up on this server</Trans>
                      </p>
                    </>
                  }
                  control={
                    provider === "telegram" && canSetUpTelegram && !settingUpTelegram ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setSettingUpTelegram(true)}
                      >
                        <Trans>Set up</Trans>
                      </Button>
                    ) : provider === "whatsapp" && canSetUpLine ? (
                      <Button size="sm" variant="outline" onClick={() => setConnectingLine(true)}>
                        <Trans>Set up</Trans>
                      </Button>
                    ) : undefined
                  }
                />,
              );
            }
            return rows;
          })}
        </SettingsGroup>
        {settingUpTelegram ? (
          <form
            onSubmit={(event) => void saveTelegram(event)}
            className="mt-3 flex flex-col gap-2"
            data-testid="telegram-setup"
          >
            <Input
              type="password"
              autoComplete="off"
              aria-label={t`Telegram bot token`}
              placeholder={t`Bot token from @BotFather`}
              value={telegramToken}
              onChange={(event) => setTelegramToken(event.target.value)}
            />
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={savingTelegram || !telegramToken.trim()}>
                <Trans>Save</Trans>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSettingUpTelegram(false);
                  setTelegramToken("");
                  setTelegramFailed(false);
                }}
              >
                <Trans>Cancel</Trans>
              </Button>
            </div>
            {telegramFailed ? (
              <p role="alert" className="text-[13px] text-destructive">
                <Trans>Telegram did not accept this token</Trans>
              </p>
            ) : null}
          </form>
        ) : null}
        {isLinking ? (
          <div
            className="mt-3 flex items-center gap-2 text-[13px] text-muted-foreground"
            data-testid="messaging-link-loading"
          >
            <Spinner aria-hidden className="size-4" />
            <Trans>Generating link code…</Trans>
          </div>
        ) : null}
        {linkCode ? (
          <div
            className="mt-3 flex flex-wrap items-center gap-4 ui-card px-4 py-4"
            data-testid="messaging-link-code"
          >
            {appDeepLink ? (
              <QRCodeSVG
                value={appDeepLink}
                size={112}
                className="shrink-0 rounded-md bg-white p-1.5"
                role="img"
                aria-label={
                  telegramDeepLink ? t`QR code to open Telegram` : t`QR code to open WhatsApp`
                }
              />
            ) : null}
            <div className="min-w-0 flex-1 space-y-3">
              <p className="text-[14px] text-foreground/75">
                {linkAddress ? (
                  <Trans>
                    Send <span className="font-mono text-foreground">{linkCode}</span> to{" "}
                    <span className="text-foreground">{linkAddress}</span> from {linkApp} within 10
                    minutes.
                  </Trans>
                ) : (
                  <Trans>
                    Send <span className="font-mono text-foreground">{linkCode}</span> from{" "}
                    {linkApp} within 10 minutes.
                  </Trans>
                )}
              </p>
              {appDeepLink ? (
                <Button
                  size="sm"
                  render={<a href={appDeepLink} target="_blank" rel="noopener noreferrer" />}
                >
                  {telegramDeepLink ? (
                    <Trans>Open in Telegram</Trans>
                  ) : (
                    <Trans>Open in WhatsApp</Trans>
                  )}
                </Button>
              ) : null}
              <p
                className="flex items-center gap-2 text-[13px] text-muted-foreground"
                data-testid="messaging-link-waiting"
              >
                <Spinner aria-hidden className="size-3.5" />
                <Trans>Waiting for you to send the code…</Trans>
              </p>
            </div>
          </div>
        ) : null}
        {justLinked && !linkCode ? (
          <p
            role="status"
            className="mt-3 text-[14px] text-success"
            data-testid="messaging-link-done"
          >
            {t`Linked. You can now talk to ${botName(justLinked.botId) ?? ""} on ${providerLabel(justLinked.provider)}.`}
          </p>
        ) : null}
      </section>

      <BridgeConnectDialog
        channel="whatsapp"
        open={connectingLine}
        onOpenChange={setConnectingLine}
        api={lineBridge}
        onConnected={() => void refresh().catch(() => undefined)}
        title={t`WhatsApp for talking to bots`}
        notice={
          <p className="text-sm text-muted-foreground">
            <Trans>
              Scan with the WhatsApp of the number people will message. The connection is unofficial
              and WhatsApp may block the number, so use one set aside for this.
            </Trans>
          </p>
        }
      />

      {hasConversations ? (
        <section>
          <h3 className="text-[13px] font-medium text-muted-foreground">
            <Trans>Conversations</Trans>
          </h3>
          <ul className="mt-3 space-y-3">
            {joinedChannels.map((channel) => (
              <Row
                key={channel.id}
                actions={
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void act(() => rpc.messaging.channels.leave({ membershipId: channel.id }))
                    }
                  >
                    <Trans>Leave</Trans>
                  </Button>
                }
              >
                {channel.name ?? t`Group`}
                <Meta>{channelMeta(channel)}</Meta>
              </Row>
            ))}
            {otherConnections.map((connection) => (
              <Row
                key={connection.id}
                actions={
                  connection.status === "approved" ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void act(() =>
                          rpc.messaging.connections.revoke({ connectionId: connection.id }),
                        )
                      }
                    >
                      <Trans>Revoke</Trans>
                    </Button>
                  ) : (
                    <Meta>
                      <Trans>Pending</Trans>
                    </Meta>
                  )
                }
              >
                {connection.peerOwnerLabel}
                {"'s "}
                {connection.peerBotName}
              </Row>
            ))}
            {externalConversations.map((conversation) => {
              const bot = bots.find((candidate) => candidate.id === conversation.botId);
              const open = settingsConversationId === conversation.id;
              return (
                <li key={conversation.id} className="text-[14px] text-foreground/75">
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {conversation.displayName || t`External conversation`}
                      <Meta>{providerLabel(conversation.provider)}</Meta>
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setSettingsConversationId(open ? null : conversation.id)}
                    >
                      {open ? <Trans>Close</Trans> : <Trans>Settings</Trans>}
                    </Button>
                  </div>
                  {open && bot ? (
                    <div className="mt-4 rounded-lg border border-border px-3 py-3">
                      <ExternalConversationSettings
                        conversation={conversation}
                        bot={bot}
                        onSave={async (policy) => {
                          await rpc.externalConversations.updatePolicy({
                            externalConversationId: conversation.id,
                            ...policy,
                          });
                          await refresh();
                        }}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/**
 * The workspace's own Telegram bot: the Dono pastes the token from @BotFather in a secret field. It is checked with
 * Telegram, kept in the vault and never shown again. Once saved, the bot shows up below as "Telegram do espaço" to
 * link with a code, like the other chat apps.
 */
function WorkspaceTelegramSetup({ onChanged }: { onChanged: () => void }) {
  const { t } = useLingui();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["messaging", "workspace-telegram"],
    queryFn: () => rpc.messaging.workspaceTelegram.get(),
  });
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const data = query.data;
  if (!data || (!data.canConfigure && !data.configured)) return null;

  async function run(action: () => Promise<unknown>, failure: string) {
    setBusy(true);
    setFailed(null);
    try {
      await action();
      setToken("");
      await queryClient.invalidateQueries({ queryKey: ["messaging", "workspace-telegram"] });
      onChanged();
    } catch {
      setFailed(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-6" data-testid="workspace-telegram">
      <SettingsGroup>
        <SettingsRow
          label={
            <>
              <p>
                <Trans>Telegram do espaço</Trans>
              </p>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                {data.configured ? (
                  data.username ? (
                    t`Conectado como @${data.username}. Vincule abaixo com um código.`
                  ) : (
                    <Trans>Conectado. Vincule abaixo com um código.</Trans>
                  )
                ) : (
                  <Trans>
                    Use o bot do próprio espaço: crie um no @BotFather e cole o token. Ele fica no cofre e
                    ninguém consegue ver depois.
                  </Trans>
                )}
              </p>
            </>
          }
          control={
            data.configured && data.canConfigure ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => rpc.messaging.workspaceTelegram.remove(),
                    t`Não foi possível desconectar`,
                  )
                }
              >
                <Trans>Desconectar</Trans>
              </Button>
            ) : undefined
          }
        />
      </SettingsGroup>
      {!data.configured && data.canConfigure ? (
        <form
          className="mt-3 flex flex-col gap-2"
          data-testid="workspace-telegram-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () => rpc.messaging.workspaceTelegram.save({ token: token.trim() }),
              t`O Telegram não aceitou este token`,
            );
          }}
        >
          <Input
            type="password"
            autoComplete="off"
            aria-label={t`Token do bot do Telegram`}
            placeholder={t`Token do @BotFather`}
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
          <div>
            <Button type="submit" size="sm" disabled={busy || !token.trim()}>
              <Trans>Conectar</Trans>
            </Button>
          </div>
          {failed ? (
            <p role="alert" className="text-[13px] text-destructive">
              {failed}
            </p>
          ) : null}
        </form>
      ) : failed ? (
        <p role="alert" className="mt-2 text-[13px] text-destructive">
          {failed}
        </p>
      ) : null}
    </section>
  );
}
