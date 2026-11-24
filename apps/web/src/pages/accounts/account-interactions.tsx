import type {
  Account,
  AssignInboxThreadInput,
  Contact,
  CreateInteractionInput,
  InboxThreadState,
  Interaction,
  InteractionChannel,
  InteractionKind,
  MarkInboxThreadReadInput,
  PendingApproval,
  SenderAccount,
  SendInboxReplyInput,
  Sequence,
} from "@althius/contracts";
import { isUsableAddress } from "@althius/contracts";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  FieldTitle,
  Input,
  OptionSelect,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { addressesOn, addressText } from "../../lib/accounts/contact-links";
import { INBOX_ENABLED } from "../../lib/features";
import { ChannelMark } from "../sequences/channel-mark";
import type { CallIntelligenceActions } from "./call-intelligence";
import { InteractionsInbox } from "./interactions-inbox";

/** What a person records by hand. A message and an e-mail have a side; a call, a meeting and a note do not. */
export type RecordWhat = "message" | "email" | "call" | "meeting" | "note";
export type RecordDirection = "sent" | "received";

export interface RecordDraft {
  what: RecordWhat;
  /** Only for a message. */
  channel: "whatsapp" | "linkedin";
  direction: RecordDirection;
  contactId: string;
  /** One of the contact's addresses, or OTHER_ADDRESS when a new one is typed in `newAddress`. */
  address: string;
  newAddress: string;
  /** `YYYY-MM-DD` and `HH:mm` in the reader's time zone. */
  date: string;
  time: string;
  note: string;
}

const pad = (value: number) => String(value).padStart(2, "0");

export function emptyDraft(now: Date, contactId = ""): RecordDraft {
  return {
    what: "message",
    channel: "whatsapp",
    direction: "sent",
    contactId,
    address: "",
    newAddress: "",
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    note: "",
  };
}

/** Picked in the address list to type an address the contact does not have yet; it is kept as one more of theirs. */
export const OTHER_ADDRESS = "__other__";

/** The channel the record happened on, for picking the person's address. */
export function draftChannel(draft: RecordDraft): InteractionChannel | null {
  if (draft.what === "message") return draft.channel;
  if (draft.what === "email") return "email";
  if (draft.what === "call") return "phone";
  return null;
}

/**
 * The address the record goes with: the one picked, a new one typed, or the contact's first on the channel when none
 * was touched. Null when there is none, or a typed one is not usable yet.
 */
export function draftAddress(
  draft: RecordDraft,
  contact: Contact | undefined,
): { address: string; remember: boolean } | null {
  const channel = draftChannel(draft);
  if (!contact || !channel) return null;
  const addresses = addressesOn(contact, channel);
  if (draft.address === OTHER_ADDRESS || addresses.length === 0) {
    const typed = draft.newAddress.trim();
    const kind = channel === "email" ? "email" : channel === "linkedin" ? "linkedin" : "phone";
    return typed && isUsableAddress(kind, typed) ? { address: typed, remember: true } : null;
  }
  const picked = draft.address || addresses[0]?.value;
  return picked ? { address: picked, remember: false } : null;
}

/** A new address was typed but does not look like one yet, so the record waits. */
export function draftAddressInvalid(draft: RecordDraft, contact: Contact | undefined): boolean {
  const channel = draftChannel(draft);
  if (!contact || !channel) return false;
  const typing = draft.address === OTHER_ADDRESS || addressesOn(contact, channel).length === 0;
  return typing && draft.newAddress.trim() !== "" && draftAddress(draft, contact) === null;
}

/** The draft as the API takes it. */
export function draftToInput(
  accountId: string,
  draft: RecordDraft,
  contact?: Contact,
): CreateInteractionInput {
  const kind: InteractionKind =
    draft.what === "message"
      ? draft.direction === "sent"
        ? "message_sent"
        : "message_received"
      : draft.what === "email"
        ? draft.direction === "sent"
          ? "email_sent"
          : "email_received"
        : draft.what;
  const channel = draftChannel(draft);
  const [year, month, day] = draft.date.split("-").map(Number);
  const [hour, minute] = draft.time.split(":").map(Number);
  const at = new Date(year ?? 0, (month ?? 1) - 1, day ?? 1, hour ?? 0, minute ?? 0);
  return {
    accountId,
    kind,
    ...(channel ? { channel } : {}),
    ...(draft.contactId ? { contactId: draft.contactId } : {}),
    ...(() => {
      const picked = draftAddress(draft, contact);
      if (!picked) return {};
      return picked.remember
        ? { address: picked.address, rememberAddress: true }
        : { address: picked.address };
    })(),
    ...(Number.isNaN(at.getTime()) ? {} : { occurredAt: at.toISOString() }),
    ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
  };
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <Field>
      <FieldTitle>{label}</FieldTitle>
      <ToggleGroup
        aria-label={label}
        variant="outline"
        size="sm"
        spacing={0}
        value={[value]}
        onValueChange={(next: unknown[]) => {
          const chosen = next[0] as T | undefined;
          if (chosen) onChange(chosen);
        }}
      >
        {options.map((option) => (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            aria-label={option.label}
            // The theme's toggle marks the chosen one as faintly as a hover; in this form the choice must read at a
            // glance, so it takes the primary button's pair, which keeps its contrast in light and dark.
            className="aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/90 aria-pressed:hover:text-primary-foreground"
          >
            {option.icon}
            {option.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Field>
  );
}

function WhichAddress({ channel }: { channel: InteractionChannel }) {
  if (channel === "email") return <Trans>Which e-mail</Trans>;
  if (channel === "linkedin") return <Trans>Which profile</Trans>;
  return <Trans>Which number</Trans>;
}

/**
 * The fields of a manual record: what it was, on which channel and from which side, with whom and at which of their
 * addresses, when, and what was said. The dialog holds it; it stands alone so it can be checked on its own.
 */
export function RecordFields({
  draft,
  contacts,
  onChange,
}: {
  draft: RecordDraft;
  contacts: readonly Contact[];
  onChange: (draft: RecordDraft) => void;
}) {
  const { t } = useLingui();
  const id = useId();
  const set = (patch: Partial<RecordDraft>) => onChange({ ...draft, ...patch });
  const contact = contacts.find((entry) => entry.id === draft.contactId);
  const channel = draftChannel(draft);
  const addresses = contact && channel ? addressesOn(contact, channel) : [];
  const sided = draft.what === "message" || draft.what === "email";
  const invalid = draftAddressInvalid(draft, contact);
  const name = contact?.name ?? t`the person`;
  return (
    <div className="flex flex-col gap-4">
      <Choice<RecordWhat>
        label={t`What was it`}
        value={draft.what}
        onChange={(what) => set({ what, address: "", newAddress: "" })}
        options={[
          { value: "message", label: t`Message` },
          { value: "email", label: t`E-mail` },
          { value: "call", label: t({ message: "Call", context: "interaction kind" }) },
          { value: "meeting", label: t`Meeting` },
          { value: "note", label: t({ message: "Note", context: "interaction kind" }) },
        ]}
      />
      {draft.what === "message" ? (
        <Choice<"whatsapp" | "linkedin">
          label={t`Channel`}
          value={draft.channel}
          onChange={(next) => set({ channel: next, address: "", newAddress: "" })}
          options={[
            {
              value: "whatsapp",
              label: "WhatsApp",
              icon: <ChannelMark channel="whatsapp" size={16} />,
            },
            {
              value: "linkedin",
              label: "LinkedIn",
              icon: <ChannelMark channel="linkedin" size={16} />,
            },
          ]}
        />
      ) : null}
      {sided ? (
        <Choice<RecordDirection>
          label={t`Who wrote`}
          value={draft.direction}
          onChange={(direction) => set({ direction })}
          options={[
            { value: "sent", label: t`I sent it` },
            { value: "received", label: t`${name} sent it` },
          ]}
        />
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <FieldLabel htmlFor={`${id}-contact`}>
            <Trans>Contact</Trans>
          </FieldLabel>
          <OptionSelect
            id={`${id}-contact`}
            aria-label={t`Contact`}
            value={draft.contactId || null}
            onValueChange={(contactId) => set({ contactId, address: "", newAddress: "" })}
            options={contacts.map((entry) => ({ value: entry.id, label: entry.name }))}
          />
        </Field>
        {channel && contact && addresses.length > 0 ? (
          <Field>
            <FieldLabel htmlFor={`${id}-address`}>
              <WhichAddress channel={channel} />
            </FieldLabel>
            <OptionSelect
              id={`${id}-address`}
              aria-label={
                channel === "email"
                  ? t`Which e-mail`
                  : channel === "linkedin"
                    ? t`Which profile`
                    : t`Which number`
              }
              value={draft.address || addresses[0]?.value || null}
              onValueChange={(address) => set({ address })}
              options={[
                ...addresses.map((entry) => ({
                  value: entry.value,
                  label: [addressText(channel, entry.value), entry.label]
                    .filter(Boolean)
                    .join(" · "),
                })),
                {
                  value: OTHER_ADDRESS,
                  label:
                    channel === "email"
                      ? t`Another e-mail…`
                      : channel === "linkedin"
                        ? t`Another profile…`
                        : t`Another number…`,
                },
              ]}
            />
          </Field>
        ) : null}
      </div>
      {channel && contact && (draft.address === OTHER_ADDRESS || addresses.length === 0) ? (
        <Field>
          <FieldLabel htmlFor={`${id}-new-address`}>
            {channel === "email" ? (
              <Trans>{name}'s e-mail</Trans>
            ) : channel === "linkedin" ? (
              <Trans>{name}'s LinkedIn profile</Trans>
            ) : (
              <Trans>{name}'s number</Trans>
            )}
          </FieldLabel>
          <Input
            id={`${id}-new-address`}
            type={channel === "email" ? "email" : channel === "linkedin" ? "url" : "tel"}
            inputMode={channel === "email" ? "email" : channel === "linkedin" ? "url" : "tel"}
            placeholder={
              channel === "email"
                ? "nome@empresa.com.br"
                : channel === "linkedin"
                  ? "linkedin.com/in/…"
                  : "(11) 98765-4321"
            }
            value={draft.newAddress}
            aria-invalid={invalid || undefined}
            aria-describedby={`${id}-new-address-hint`}
            onChange={(event) => set({ newAddress: event.target.value })}
          />
          <p
            id={`${id}-new-address-hint`}
            className={cn("text-xs", invalid ? "text-destructive" : "text-muted-foreground")}
          >
            {invalid ? (
              channel === "email" ? (
                <Trans>That does not look like an e-mail address.</Trans>
              ) : channel === "linkedin" ? (
                <Trans>Paste the address of the LinkedIn profile.</Trans>
              ) : (
                <Trans>Type the number with the area code.</Trans>
              )
            ) : (
              <Trans>It is saved on {name}'s contact.</Trans>
            )}
          </p>
        </Field>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <FieldLabel htmlFor={`${id}-date`}>
            <Trans>Day</Trans>
          </FieldLabel>
          <Input
            id={`${id}-date`}
            type="date"
            value={draft.date}
            onChange={(event) => set({ date: event.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-time`}>
            <Trans>Time</Trans>
          </FieldLabel>
          <Input
            id={`${id}-time`}
            type="time"
            value={draft.time}
            onChange={(event) => set({ time: event.target.value })}
          />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-note`}>
          {draft.what === "message" || draft.what === "email" ? (
            <Trans>What was written</Trans>
          ) : (
            <Trans>What was said</Trans>
          )}
        </FieldLabel>
        <Textarea
          id={`${id}-note`}
          value={draft.note}
          onChange={(event) => set({ note: event.target.value })}
          rows={3}
        />
      </Field>
    </div>
  );
}

function RecordDialog({
  accountId,
  contacts,
  open,
  onOpenChange,
  onCreate,
  onUploadAudio,
  initialContactId,
}: {
  accountId: string;
  contacts: readonly Contact[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (input: CreateInteractionInput) => Promise<unknown>;
  onUploadAudio?: (interactionId: string, file: File) => Promise<unknown>;
  initialContactId: string;
}) {
  const { t } = useLingui();
  const audioId = useId();
  const [draft, setDraft] = useState(() => emptyDraft(new Date(), initialContactId));
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const blocked = draftAddressInvalid(
    draft,
    contacts.find((entry) => entry.id === draft.contactId),
  );
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || blocked) return;
    setSaving(true);
    setFailed(false);
    try {
      const created = await onCreate(
        draftToInput(
          accountId,
          draft,
          contacts.find((entry) => entry.id === draft.contactId),
        ),
      );
      if (
        draft.what === "call" &&
        audioFile &&
        onUploadAudio &&
        created &&
        typeof created === "object" &&
        "id" in created &&
        typeof created.id === "string"
      ) {
        await onUploadAudio(created.id, audioFile);
      }
      setDraft(emptyDraft(new Date(), draft.contactId));
      setAudioFile(null);
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <RecordHeader />
          <RecordFields
            draft={draft}
            contacts={contacts}
            onChange={(next) => {
              setDraft(next);
              if (next.what !== "call") setAudioFile(null);
            }}
          />
          {draft.what === "call" && onUploadAudio ? (
            <Field>
              <FieldLabel htmlFor={audioId}>
                <Trans>Call audio (optional)</Trans>
              </FieldLabel>
              <Input
                id={audioId}
                type="file"
                accept="audio/*"
                aria-label={t`Call audio (optional)`}
                data-testid="record-call-audio-input"
                onChange={(event) => setAudioFile(event.target.files?.[0] ?? null)}
              />
              <p className="text-xs text-muted-foreground">
                <Trans>
                  Transcribed locally with Whisper and summarized using your connected model.
                </Trans>
              </p>
            </Field>
          ) : null}
          {failed ? (
            <p role="alert" className="text-[13px] text-destructive">
              <Trans>Couldn't save. Try again.</Trans>
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={saving || blocked}>
              <Trans>Record</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RecordHeader() {
  return (
    <DialogHeader>
      <DialogTitle>
        <Trans>Record an interaction</Trans>
      </DialogTitle>
      <DialogDescription>
        <Trans>
          For what happened outside Althius: a call, a meeting, a message from your phone.
        </Trans>
      </DialogDescription>
    </DialogHeader>
  );
}

/** The filter value for the touches recorded without a person. */
export const NO_CONTACT = "__none__";

/**
 * Everyone the account has talked with, by name, to read the history of one person; and the touches recorded without
 * anyone, when there are some.
 */
export function ContactFilter({
  contacts,
  counts,
  withoutContact,
  value,
  onChange,
}: {
  contacts: readonly Contact[];
  counts: ReadonlyMap<string, number>;
  /** How many touches name no one. */
  withoutContact: number;
  value: string | null;
  onChange: (contactId: string | null) => void;
}) {
  const { t } = useLingui();
  const chip = (active: boolean) =>
    cn(
      "inline-flex h-7 items-center rounded-full border px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
      active
        ? "border-foreground bg-foreground text-background"
        : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
    );
  return (
    <fieldset
      aria-label={t`Show interactions with`}
      className="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0"
    >
      <button
        type="button"
        aria-pressed={value === null}
        className={chip(value === null)}
        onClick={() => onChange(null)}
      >
        <Trans>Everyone</Trans>
      </button>
      {contacts
        .filter((contact) => counts.has(contact.id))
        .map((contact) => (
          <button
            key={contact.id}
            type="button"
            aria-pressed={value === contact.id}
            className={chip(value === contact.id)}
            onClick={() => onChange(contact.id)}
          >
            {contact.name}
          </button>
        ))}
      {withoutContact > 0 ? (
        <button
          type="button"
          aria-pressed={value === NO_CONTACT}
          className={chip(value === NO_CONTACT)}
          onClick={() => onChange(NO_CONTACT)}
        >
          <Trans>No contact</Trans>
        </button>
      ) : null}
    </fieldset>
  );
}

/** Unified replies inbox across Email, LinkedIn, and WhatsApp, plus a manual record dialog. */
export function AccountInteractions({
  accountId,
  interactions,
  contacts,
  archived,
  onCreate,
  watching,
  onWatch,
  sources,
  gmail = false,
  commercial = false,
  initialFilter = null,
  pickerOpenFor,
  accounts,
  threadStates,
  senderAccounts,
  members,
  currentUserId,
  pendingSequences,
  pendingApprovals,
  onMarkRead,
  onAssignThread,
  onSendReply,
  onApproveSequence,
  onRejectSequence,
  onAnswerApproval,
  onOpenAccount,
  onOpenSequences,
  onOpenApprovals,
  callActions,
}: {
  accountId: string;
  interactions: Interaction[];
  contacts: Contact[];
  archived: boolean;
  onCreate: (input: CreateInteractionInput) => Promise<unknown>;
  /** Whether the person hears when each contact replies, and the way to change it. */
  watching?: ReadonlyMap<string, boolean>;
  onWatch?: (contactId: string, watching: boolean) => void;
  /** Connectors a record came from, drawn beside the inbox controls. */
  sources?: readonly { name: string; slug: string }[];
  /** The person has Gmail connected, so writing an e-mail opens it instead of the mail app. */
  gmail?: boolean;
  /** Enables Hub commercial inbox controls (filters, read/owner state, composer, approvals). Off on AccountPage. */
  commercial?: boolean;
  initialFilter?: string | null;
  /** Preview only. */
  pickerOpenFor?: string;
  accounts?: readonly Pick<Account, "id" | "name" | "assignedUserId" | "assignedUserName">[];
  threadStates?: readonly InboxThreadState[];
  senderAccounts?: readonly SenderAccount[];
  members?: readonly { userId: string; name: string }[];
  currentUserId?: string | null;
  pendingSequences?: readonly Sequence[];
  pendingApprovals?: readonly PendingApproval[];
  onMarkRead?: (input: MarkInboxThreadReadInput) => Promise<unknown>;
  onAssignThread?: (input: AssignInboxThreadInput) => Promise<unknown>;
  onSendReply?: (input: SendInboxReplyInput) => Promise<unknown>;
  onApproveSequence?: (id: string) => Promise<unknown>;
  onRejectSequence?: (id: string) => Promise<unknown>;
  onAnswerApproval?: (approval: PendingApproval, answer: string) => Promise<unknown>;
  onOpenAccount?: (accountId: string) => void;
  onOpenSequences?: () => void;
  onOpenApprovals?: () => void;
  callActions?: CallIntelligenceActions;
}) {
  const [recording, setRecording] = useState(false);
  const [recordContactId, setRecordContactId] = useState<string>("");
  const commercialMode = INBOX_ENABLED && commercial;

  return (
    <>
      <InteractionsInbox
        interactions={interactions}
        contacts={contacts}
        archived={archived}
        gmail={gmail}
        commercial={commercialMode}
        sources={sources ?? []}
        initialContactId={initialFilter}
        {...(pickerOpenFor ? { pickerOpenFor } : {})}
        {...(watching ? { watching } : {})}
        {...(onWatch && !archived ? { onWatch } : {})}
        {...(callActions ? { callActions } : {})}
        {...(commercialMode
          ? {
              ...(accounts ? { accounts } : {}),
              ...(threadStates ? { threadStates } : {}),
              ...(senderAccounts ? { senderAccounts } : {}),
              ...(members ? { members } : {}),
              ...(currentUserId !== undefined ? { currentUserId } : {}),
              ...(pendingSequences ? { pendingSequences } : {}),
              ...(pendingApprovals ? { pendingApprovals } : {}),
              ...(onMarkRead ? { onMarkRead } : {}),
              ...(onAssignThread ? { onAssignThread } : {}),
              ...(onSendReply ? { onSendReply } : {}),
              ...(onApproveSequence ? { onApproveSequence } : {}),
              ...(onRejectSequence ? { onRejectSequence } : {}),
              ...(onAnswerApproval ? { onAnswerApproval } : {}),
              ...(onOpenAccount ? { onOpenAccount } : {}),
              ...(onOpenSequences ? { onOpenSequences } : {}),
              ...(onOpenApprovals ? { onOpenApprovals } : {}),
            }
          : {})}
        onOpenRecord={(activeContactId) => {
          setRecordContactId(activeContactId ?? "");
          setRecording(true);
        }}
      />
      {archived ? null : (
        <RecordDialog
          accountId={accountId}
          contacts={contacts}
          open={recording}
          onOpenChange={setRecording}
          onCreate={onCreate}
          {...(callActions?.onUploadAudio ? { onUploadAudio: callActions.onUploadAudio } : {})}
          initialContactId={recordContactId}
        />
      )}
    </>
  );
}
