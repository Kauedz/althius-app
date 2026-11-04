import type { CreateSequenceInput, SequenceChannel } from "@althius/contracts";
import { SEQUENCE_CHANNELS, SEQUENCE_NAME_MAX_LENGTH } from "@althius/contracts";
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
import { type FormEvent, useState } from "react";
import { useChannelLabels } from "./sequence-labels";

/** Starts a sequence by hand: for which account, what to call it and its first message. It arrives as a proposal. */
export function NewSequenceDialog({
  open,
  onOpenChange,
  accounts,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: { id: string; name: string }[];
  onCreate: (input: CreateSequenceInput) => Promise<void>;
}) {
  const { t } = useLingui();
  const channels = useChannelLabels();
  const [accountId, setAccountId] = useState("");
  const [name, setName] = useState("");
  const [channel, setChannel] = useState<SequenceChannel>("email");
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = accountId || accounts[0]?.id || "";
  const ready =
    chosen && name.trim() && title.trim() && body.trim() && (channel !== "email" || subject.trim());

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
            title: title.trim(),
            ...(channel === "email" ? { subject: subject.trim() } : {}),
            body: body.trim(),
          },
        ],
      });
      setName("");
      setTitle("");
      setSubject("");
      setBody("");
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>New sequence</Trans>
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <NativeSelect
            aria-label={t`Account`}
            value={chosen}
            onChange={(event) => setAccountId(event.target.value)}
          >
            {accounts.map((account) => (
              <NativeSelectOption key={account.id} value={account.id}>
                {account.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Input
            aria-label={t`Name`}
            placeholder={t`Name`}
            maxLength={SEQUENCE_NAME_MAX_LENGTH}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <NativeSelect
            aria-label={t`Channel`}
            value={channel}
            onChange={(event) => setChannel(event.target.value as SequenceChannel)}
          >
            {SEQUENCE_CHANNELS.map((item) => (
              <NativeSelectOption key={item} value={item}>
                {channels[item]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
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
          <Textarea
            aria-label={t`Message`}
            placeholder={t`Message`}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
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
