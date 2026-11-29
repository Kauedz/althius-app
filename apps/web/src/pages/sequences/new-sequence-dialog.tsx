import type {
  Contact,
  CreateSequenceInput,
  LinkedinKind,
  SequenceChannel,
  ValidateWhatsappResult,
} from "@althius/contracts";
import { LINKEDIN_KINDS, SEQUENCE_CHANNELS, SEQUENCE_NAME_MAX_LENGTH } from "@althius/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { CheckCircle2, Loader2, ShieldAlert } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useChannelLabels, useLinkedinKindLabels } from "./sequence-labels";

/** Starts a sequence by hand: for which account, optional contact, what to call it and its first step. */
export function NewSequenceDialog({
  open,
  onOpenChange,
  accounts,
  contacts = [],
  onAccountChange,
  onValidateWhatsapp,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: { id: string; name: string; reachable?: boolean }[];
  contacts?: readonly Pick<
    Contact,
    "id" | "name" | "phone" | "email" | "linkedinUrl" | "whatsappStatus"
  >[];
  onAccountChange?: (accountId: string) => void;
  onValidateWhatsapp?: (phone: string, contactId: string) => Promise<ValidateWhatsappResult>;
  onCreate: (input: CreateSequenceInput) => Promise<void>;
}) {
  const { t } = useLingui();
  const channels = useChannelLabels();
  const kinds = useLinkedinKindLabels();
  const [accountId, setAccountId] = useState("");
  const [contactId, setContactId] = useState("");
  const [name, setName] = useState("");
  const [channel, setChannel] = useState<SequenceChannel>("email");
  const [linkedinKind, setLinkedinKind] = useState<LinkedinKind>("message");
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [checkingWhatsapp, setCheckingWhatsapp] = useState(false);
  const [whatsappResult, setWhatsappResult] = useState<ValidateWhatsappResult | null>(null);

  const chosen = accountId || (accounts.find((a) => a.reachable !== false) ?? accounts[0])?.id || "";
  const selectedContact = contacts.find((c) => c.id === contactId);
  const needsBody = channel !== "linkedin" || linkedinKind !== "connection";
  const ready =
    chosen &&
    name.trim() &&
    title.trim() &&
    (!needsBody || body.trim()) &&
    (channel !== "email" || subject.trim()) &&
    // A WhatsApp step goes to a number known to be on WhatsApp.
    (channel !== "whatsapp" ||
      !selectedContact ||
      selectedContact.whatsappStatus === "valid" ||
      whatsappResult?.status === "valid");

  async function validateWhatsappPhone() {
    if (!onValidateWhatsapp || !selectedContact?.phone || checkingWhatsapp) return;
    setCheckingWhatsapp(true);
    setWhatsappResult(null);
    try {
      setWhatsappResult(await onValidateWhatsapp(selectedContact.phone, selectedContact.id));
    } catch {
      setWhatsappResult({ status: "no_account", identifier: null });
    } finally {
      setCheckingWhatsapp(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await onCreate({
        accountId: chosen,
        name: name.trim(),
        steps: [
          {
            channel,
            ...(channel === "linkedin" && linkedinKind !== "message" ? { linkedinKind } : {}),
            ...(contactId ? { contactId } : {}),
            title: title.trim(),
            ...(channel === "email" ? { subject: subject.trim() } : {}),
            body: needsBody ? body.trim() : "",
          },
        ],
      });
      setName("");
      setContactId("");
      setTitle("");
      setSubject("");
      setBody("");
      setWhatsappResult(null);
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <Trans>New sequence</Trans>
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <NativeSelect
            aria-label={t`Account`}
            value={chosen}
            onChange={(event) => {
              const nextId = event.target.value;
              setAccountId(nextId);
              setContactId("");
              setWhatsappResult(null);
              onAccountChange?.(nextId);
            }}
          >
            {accounts.map((account) => (
              <NativeSelectOption
                key={account.id}
                value={account.id}
                disabled={account.reachable === false}
              >
                {account.reachable === false
                  ? t`${account.name} · no contact to reach`
                  : account.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {contacts.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect
                aria-label={t`Contact`}
                value={contactId}
                onChange={(event) => {
                  setContactId(event.target.value);
                  setWhatsappResult(null);
                }}
                className="min-w-0 flex-1"
              >
                <NativeSelectOption value="">{t`Any contact`}</NativeSelectOption>
                {contacts.map((contact) => (
                  <NativeSelectOption key={contact.id} value={contact.id}>
                    {contact.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              {channel === "whatsapp" && selectedContact?.phone && onValidateWhatsapp ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={checkingWhatsapp}
                  onClick={() => void validateWhatsappPhone()}
                >
                  {checkingWhatsapp ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  <Trans>Validate WhatsApp</Trans>
                </Button>
              ) : null}
            </div>
          ) : null}
          {whatsappResult ? (
            <p className="flex items-center gap-1.5 text-xs">
              {whatsappResult.status === "valid" ? (
                <>
                  <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
                  <span className="text-success">
                    {t`Valid WhatsApp number`} ({whatsappResult.identifier})
                  </span>
                </>
              ) : whatsappResult.status === "unavailable" || whatsappResult.status === "invalid" ? (
                <>
                  <ShieldAlert className="size-3.5 text-destructive" aria-hidden="true" />
                  <span className="text-destructive">
                    {whatsappResult.status === "invalid"
                      ? t`Invalid phone number format`
                      : t`This WhatsApp number is not registered on WhatsApp`}
                  </span>
                </>
              ) : (
                <>
                  <ShieldAlert className="size-3.5 text-warning" aria-hidden="true" />
                  <span className="text-warning">{t`Connect WhatsApp first to validate numbers`}</span>
                </>
              )}
            </p>
          ) : null}
          <Input
            aria-label={t`Name`}
            placeholder={t`Name`}
            maxLength={SEQUENCE_NAME_MAX_LENGTH}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <NativeSelect
              aria-label={t`Channel`}
              value={channel}
              onChange={(event) => {
                setChannel(event.target.value as SequenceChannel);
                setWhatsappResult(null);
              }}
              className="min-w-0 flex-1"
            >
              {SEQUENCE_CHANNELS.map((item) => (
                <NativeSelectOption key={item} value={item}>
                  {channels[item]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {channel === "linkedin" ? (
              <NativeSelect
                aria-label={t`LinkedIn type`}
                value={linkedinKind}
                onChange={(event) => setLinkedinKind(event.target.value as LinkedinKind)}
                className="min-w-0 flex-1"
              >
                {LINKEDIN_KINDS.map((kind) => (
                  <NativeSelectOption key={kind} value={kind}>
                    {kinds[kind]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : null}
          </div>
          <Input
            aria-label={t`Title`}
            placeholder={t`Title`}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          {channel === "email" ? (
            <Input
              aria-label={t`Subject`}
              placeholder={t`Subject`}
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
          ) : null}
          {needsBody ? (
            <Textarea
              aria-label={t`Message`}
              placeholder={t`Message`}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              className="min-h-28"
            />
          ) : null}
          {failed ? (
            <p role="alert" className="text-[13px] text-destructive">
              <Trans>Couldn't do it. Try again.</Trans>
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={!ready || saving}>
              <Trans>Create</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
