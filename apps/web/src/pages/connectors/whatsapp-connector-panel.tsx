// W3a: painel do WhatsApp na loja de conectores (vários números, quem pode escrever, solicitações).
// Copiado do OpenBot: packages/ui/src/features/settings/WhatsAppIntegrationPanel.tsx (WhatsAppIntegrationPanel,
// SendersSection, SenderAccessSelect, RequestsSection, ContactDialog, GroupDialog, numberName, maskedNumber)
// -> apps/web/src/pages/connectors/whatsapp-connector-panel.tsx (Solid -> React, componentes do Althius, rpc
// connectorStore). Sem o orquestrador do OpenBot nem a "Mensagem Trabalhando nisso…" (o Althius ainda não envia).
import type { ConnectorLink, ConnectorProviderState, ConnectorSender } from "@althius/contracts";
import { WHATSAPP_SENDER_LIMITS } from "@althius/contracts";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Disclosure,
  Input,
  Label,
  NativeSelect,
  NativeSelectOption,
  Spinner,
  SwitchField,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { UserRound, UsersRound } from "lucide-react";
import type { FormEvent } from "react";
import { useEffect, useId, useState } from "react";
import { SettingsGroup } from "../../components/SettingsRows";
import { useSpaceRpc } from "../../lib/space-rpc";
import { DisconnectDialog, useConnectorAction } from "./connector-parts";
import { ProviderMark } from "./connector-store-panel";
import { WhatsAppLinkDialog, whatsappDigits } from "./whatsapp-link-dialog";

/** Copiado do OpenBot: numberName. */
function numberName(link: ConnectorLink): string {
  return link.displayName || link.address || "WhatsApp";
}

/** Copiado do OpenBot: maskedNumber. */
function maskedNumber(digits: string): string {
  return `+${digits.slice(0, 2)} ••• ${digits.slice(-3)}`;
}

/** The bridge names a group by its WhatsApp id, `…@g.us`; a pasted id without the suffix gets it. */
export function groupId(value: string): string | null {
  const trimmed = value.trim();
  if (/^[\d-]{6,64}@g\.us$/.test(trimmed)) return trimmed;
  if (/^[\d-]{6,64}$/.test(trimmed)) return `${trimmed}@g.us`;
  return null;
}

export function WhatsAppConnectorPanel({
  state,
  onChanged,
}: {
  state: ConnectorProviderState;
  onChanged: () => Promise<void>;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const { busy, run } = useConnectorAction(onChanged);
  const [linking, setLinking] = useState(false);
  const [disconnecting, setDisconnecting] = useState<ConnectorLink | null>(null);
  const [addingContact, setAddingContact] = useState<ConnectorLink | null>(null);
  const [addingGroup, setAddingGroup] = useState<ConnectorLink | null>(null);
  const links = state.links.filter((link) => link.status !== "pending");
  const canLink = state.bridgeAvailable || state.fallbackAvailable;

  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup
        data-testid="whatsapp-numbers"
        title={
          <span className="flex items-center justify-between gap-3">
            <Trans>Numbers</Trans>
            {canLink ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setLinking(true)}
                data-testid="whatsapp-link-number"
              >
                <Trans>Link a number</Trans>
              </Button>
            ) : null}
          </span>
        }
      >
        {links.map((link) => (
          <div key={link.id} className="flex flex-col gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <ProviderMark provider="whatsapp" size={32} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium leading-5">{numberName(link)}</p>
                <p className="text-[13px] leading-5 text-muted-foreground">
                  {link.status === "attention" || link.status === "disconnected"
                    ? t`WhatsApp removed this link. Link the number again.`
                    : link.mode === "personal"
                      ? t`Your "Message yourself" chat and the people you allow talk to the bots.`
                      : t`The people you allow talk to the bots. Others get a code to pass to you.`}
                </p>
              </div>
              {!link.enabled ? <Badge variant="neutral">{t`Paused`}</Badge> : null}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={
                  link.enabled ? t`Pause ${numberName(link)}` : t`Resume ${numberName(link)}`
                }
                onClick={() =>
                  void run(() =>
                    rpc.connectorStore.settings({ linkId: link.id, enabled: !link.enabled }),
                  )
                }
              >
                {link.enabled ? t`Pause` : t`Resume`}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={busy}
                aria-label={t`Disconnect ${numberName(link)}`}
                onClick={() => setDisconnecting(link)}
              >
                <Trans>Disconnect</Trans>
              </Button>
            </div>
            <SwitchField
              checked={link.mode === "personal"}
              disabled={busy}
              onCheckedChange={(checked) =>
                void run(() =>
                  rpc.connectorStore.settings({
                    linkId: link.id,
                    mode: checked ? "personal" : "bot_only",
                  }),
                )
              }
              label={t`Personal number`}
              description={t`Only your "Message yourself" chat and the people you allow can write. When off, unknown people get a code to pass to you.`}
            />
            <Disclosure
              summary={
                <span className="text-[13px] text-muted-foreground">
                  <Trans>More options</Trans>
                </span>
              }
              contentClassName="pt-3"
            >
              <SwitchField
                checked={link.statusReactions}
                disabled={busy}
                onCheckedChange={(checked) =>
                  void run(() =>
                    rpc.connectorStore.settings({ linkId: link.id, statusReactions: checked }),
                  )
                }
                label={t`Status reactions`}
                description={t`Reacts with 👀 when a message arrives and with ✅ when the answer is ready.`}
              />
            </Disclosure>
          </div>
        ))}
        {links.length === 0 ? (
          <p className="px-4 py-3 text-[13px] text-muted-foreground">
            {canLink
              ? t`No number yet. Link one to talk to your bots from your phone.`
              : t`This server can't link WhatsApp yet. Ask an administrator to set it up.`}
          </p>
        ) : null}
      </SettingsGroup>

      {links
        .filter((link) => link.status === "connected")
        .map((link) => (
          <div key={link.id} className="flex flex-col gap-6">
            <SendersSection
              link={link}
              busy={busy}
              onAddContact={() => setAddingContact(link)}
              onAddGroup={() => setAddingGroup(link)}
              onRemove={(senderId) =>
                void run(() => rpc.connectorStore.senderRemove({ linkId: link.id, senderId }))
              }
              onSetReadOnly={(senderId, readOnly) =>
                void run(() =>
                  rpc.connectorStore.senderAccess({ linkId: link.id, senderId, readOnly }),
                )
              }
            />
            {link.mode === "bot_only" || link.pendingRequests.length > 0 ? (
              <RequestsSection
                link={link}
                busy={busy}
                onAnswer={(code, approve) =>
                  void run(() =>
                    rpc.connectorStore.requestAnswer({ linkId: link.id, code, approve }),
                  )
                }
              />
            ) : null}
          </div>
        ))}

      <WhatsAppLinkDialog
        open={linking}
        onOpenChange={setLinking}
        onLinked={() => void onChanged()}
      />
      <ContactDialog
        link={addingContact}
        busy={busy}
        onAdd={(link, sender) => {
          setAddingContact(null);
          void run(() => rpc.connectorStore.senderAdd({ linkId: link.id, sender }));
        }}
        onClose={() => setAddingContact(null)}
      />
      <GroupDialog
        link={addingGroup}
        busy={busy}
        onAdd={(link, sender) => {
          setAddingGroup(null);
          void run(() => rpc.connectorStore.senderAdd({ linkId: link.id, sender }));
        }}
        onClose={() => setAddingGroup(null)}
      />
      <DisconnectDialog
        name={disconnecting ? numberName(disconnecting) : null}
        effect={t`Nobody will reach your bots through ${disconnecting ? numberName(disconnecting) : ""} anymore. Also remove the device in WhatsApp > Linked devices if it stays there.`}
        onConfirm={() => {
          const link = disconnecting;
          setDisconnecting(null);
          if (link) void run(() => rpc.connectorStore.disconnect({ linkId: link.id }));
        }}
        onClose={() => setDisconnecting(null)}
      />
    </div>
  );
}

/** Copiado do OpenBot: SendersSection + SenderAccessSelect. */
function SendersSection({
  link,
  busy,
  onAddContact,
  onAddGroup,
  onRemove,
  onSetReadOnly,
}: {
  link: ConnectorLink;
  busy: boolean;
  onAddContact: () => void;
  onAddGroup: () => void;
  onRemove: (senderId: string) => void;
  onSetReadOnly: (senderId: string, readOnly: boolean) => void;
}) {
  const { t } = useLingui();
  const senders = link.allowedSenders;
  const atCap = senders.length >= WHATSAPP_SENDER_LIMITS.allowedSenders;
  return (
    <SettingsGroup
      data-testid="whatsapp-senders"
      title={
        <span className="flex flex-wrap items-center justify-between gap-2">
          {t`Who can write to ${numberName(link)}`}
          <span className="flex gap-2">
            <Button size="sm" variant="outline" disabled={busy || atCap} onClick={onAddContact}>
              <Trans>Add contact</Trans>
            </Button>
            <Button size="sm" variant="outline" disabled={busy || atCap} onClick={onAddGroup}>
              <Trans>Add group</Trans>
            </Button>
          </span>
        </span>
      }
    >
      {senders.map((sender) => (
        <div key={sender.id} className="flex items-center gap-3 px-4 py-3">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"
          >
            {sender.kind === "group" ? (
              <UsersRound className="size-4" />
            ) : (
              <UserRound className="size-4" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] leading-5">{sender.name}</p>
            <p className="text-[13px] leading-5 text-muted-foreground">
              {sender.kind === "group" ? t`Group` : `+${sender.id}`}
            </p>
          </div>
          <NativeSelect
            size="sm"
            aria-label={t`Access of ${sender.name}`}
            value={sender.readOnly ? "read" : "reply"}
            disabled={busy}
            onChange={(event) => {
              const readOnly = event.target.value === "read";
              if (readOnly !== sender.readOnly) onSetReadOnly(sender.id, readOnly);
            }}
          >
            <NativeSelectOption value="reply">{t`Can give tasks`}</NativeSelectOption>
            <NativeSelectOption value="read">{t`Read only`}</NativeSelectOption>
          </NativeSelect>
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            disabled={busy}
            aria-label={t`Remove ${sender.name}`}
            onClick={() => onRemove(sender.id)}
          >
            <Trans>Remove</Trans>
          </Button>
        </div>
      ))}
      {senders.length === 0 ? (
        <p className="px-4 py-3 text-[13px] text-muted-foreground">
          <Trans>Only you can write. Add a contact or a group.</Trans>
        </p>
      ) : null}
      {atCap ? (
        <p className="px-4 py-3 text-[13px] text-muted-foreground">
          {t`A number can allow up to ${WHATSAPP_SENDER_LIMITS.allowedSenders} contacts and groups.`}
        </p>
      ) : null}
    </SettingsGroup>
  );
}

/** Copiado do OpenBot: RequestsSection. */
function RequestsSection({
  link,
  busy,
  onAnswer,
}: {
  link: ConnectorLink;
  busy: boolean;
  onAnswer: (code: string, approve: boolean) => void;
}) {
  const { t } = useLingui();
  return (
    <SettingsGroup data-testid="whatsapp-requests" title={t`Requests for ${numberName(link)}`}>
      <p className="px-4 pt-3 text-[13px] leading-5 text-muted-foreground">
        <Trans>
          These people wrote to the number and got a code. Approve someone only when they give you
          the same code.
        </Trans>
      </p>
      {link.pendingRequests.map((request) => {
        const name = request.name || maskedNumber(request.senderId);
        return (
          <div key={request.code} className="flex items-center gap-3 px-4 py-3">
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"
            >
              <UserRound className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] leading-5">{name}</p>
              <p className="text-[13px] leading-5 text-muted-foreground">
                {t`Code ${request.code} · ${maskedNumber(request.senderId)}`}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={t`Approve ${name}`}
              onClick={() => onAnswer(request.code, true)}
            >
              <Trans>Approve</Trans>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              disabled={busy}
              aria-label={t`Deny ${name}`}
              onClick={() => onAnswer(request.code, false)}
            >
              <Trans>Deny</Trans>
            </Button>
          </div>
        );
      })}
      {link.pendingRequests.length === 0 ? (
        <p className="px-4 py-3 text-[13px] text-muted-foreground">
          <Trans>No requests.</Trans>
        </p>
      ) : null}
    </SettingsGroup>
  );
}

/** Copiado do OpenBot: ContactDialog. */
function ContactDialog({
  link,
  busy,
  onAdd,
  onClose,
}: {
  link: ConnectorLink | null;
  busy: boolean;
  onAdd: (link: ConnectorLink, sender: Omit<ConnectorSender, "readOnly">) => void;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const fieldId = useId();
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (!link) return;
    setPhone("");
    setName("");
    setInvalid(false);
  }, [link]);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!link) return;
    const digits = whatsappDigits(phone);
    if (!digits) {
      setInvalid(true);
      return;
    }
    onAdd(link, { kind: "contact", id: digits, name: name.trim() });
  }
  return (
    <Dialog open={link !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            <Trans>Add a contact</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans>This person can give work to your bots through WhatsApp.</Trans>
          </DialogDescription>
        </DialogHeader>
        <form id="whatsapp-contact" onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5 text-[13px]">
            <Label htmlFor={`${fieldId}-1`} className="text-[13px] text-foreground">
              <Trans>Phone number</Trans>
            </Label>
            <Input
              id={`${fieldId}-1`}
              type="tel"
              autoComplete="off"
              placeholder="+55 11 91234-5678"
              value={phone}
              aria-invalid={invalid || undefined}
              onChange={(event) => {
                setPhone(event.target.value);
                setInvalid(false);
              }}
            />
            {invalid ? (
              <span className="text-destructive">
                <Trans>Type the phone number with the country code.</Trans>
              </span>
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5 text-[13px]">
            <Label htmlFor={`${fieldId}-2`} className="text-[13px] text-foreground">
              <Trans>Name (optional)</Trans>
            </Label>
            <Input
              id={`${fieldId}-2`}
              maxLength={WHATSAPP_SENDER_LIMITS.name}
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button type="submit" form="whatsapp-contact" disabled={busy}>
            {t`Add`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Copiado do OpenBot: GroupDialog. A ponte Matrix não lista os grupos de um número, então, sem lista, o grupo
 * entra pelo id do WhatsApp (o reserva Baileys lista os grupos e mostra a busca do OpenBot).
 */
function GroupDialog({
  link,
  busy,
  onAdd,
  onClose,
}: {
  link: ConnectorLink | null;
  busy: boolean;
  onAdd: (link: ConnectorLink, sender: Omit<ConnectorSender, "readOnly">) => void;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const fieldId = useId();
  const rpc = useSpaceRpc();
  const [groups, setGroups] = useState<{ id: string; name: string }[] | null>(null);
  const [query, setQuery] = useState("");
  const [typedId, setTypedId] = useState("");
  const [name, setName] = useState("");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (!link) return;
    let live = true;
    setGroups(null);
    setQuery("");
    setTypedId("");
    setName("");
    setInvalid(false);
    rpc.connectorStore
      .groups({ linkId: link.id })
      .then((result) => {
        if (live) setGroups(result.groups);
      })
      .catch(() => {
        if (live) setGroups([]);
      });
    return () => {
      live = false;
    };
  }, [link, rpc]);
  const added = (id: string) => link?.allowedSenders.some((sender) => sender.id === id) ?? false;
  const shown = (groups ?? []).filter((group) =>
    group.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!link) return;
    const id = groupId(typedId);
    if (!id) {
      setInvalid(true);
      return;
    }
    onAdd(link, { kind: "group", id, name: name.trim() });
  }
  return (
    <Dialog open={link !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            <Trans>Add a group</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans>
              People in this group can give work to your bots when they mention the number or reply
              to it.
            </Trans>
          </DialogDescription>
        </DialogHeader>
        {groups === null ? (
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Spinner className="size-3.5" />
            <Trans>Reading the groups…</Trans>
          </div>
        ) : groups.length > 0 ? (
          <div className="flex flex-col gap-3">
            <Input
              type="search"
              aria-label={t`Search groups`}
              placeholder={t`Search groups`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <ul className="flex max-h-64 flex-col overflow-y-auto">
              {shown.map((group) => (
                <li key={group.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="truncate text-[14px]">{group.name}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || added(group.id)}
                    onClick={() =>
                      link && onAdd(link, { kind: "group", id: group.id, name: group.name })
                    }
                  >
                    {added(group.id) ? t`Added` : t`Add`}
                  </Button>
                </li>
              ))}
              {shown.length === 0 ? (
                <li className="text-[13px] text-muted-foreground">
                  <Trans>No group has this name.</Trans>
                </li>
              ) : null}
            </ul>
          </div>
        ) : (
          <form id="whatsapp-group" onSubmit={submit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5 text-[13px]">
              <Label htmlFor={`${fieldId}-3`} className="text-[13px] text-foreground">
                <Trans>Group ID</Trans>
              </Label>
              <Input
                id={`${fieldId}-3`}
                autoComplete="off"
                placeholder="120363000000000000@g.us"
                value={typedId}
                aria-invalid={invalid || undefined}
                onChange={(event) => {
                  setTypedId(event.target.value);
                  setInvalid(false);
                }}
              />
              <span className={invalid ? "text-destructive" : "text-muted-foreground"}>
                {invalid
                  ? t`Paste the group ID, like 120363000000000000@g.us.`
                  : t`Ask the bot in the group for its ID, or copy it from the group's invite details.`}
              </span>
            </div>
            <div className="flex flex-col gap-1.5 text-[13px]">
              <Label htmlFor={`${fieldId}-4`} className="text-[13px] text-foreground">
                <Trans>Name (optional)</Trans>
              </Label>
              <Input
                id={`${fieldId}-4`}
                maxLength={WHATSAPP_SENDER_LIMITS.name}
                autoComplete="off"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          {groups !== null && groups.length === 0 ? (
            <Button type="submit" form="whatsapp-group" disabled={busy}>
              {t`Add`}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
