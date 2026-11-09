import type {
  Contact,
  CreateInteractionInput,
  Interaction,
  InteractionChannel,
  InteractionKind,
} from "@althius/contracts";
import { INTERACTION_CHANNELS, INTERACTION_KINDS } from "@althius/contracts";
import { Button, Input, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, useState } from "react";
import { SectionEmpty } from "./account-section";
import { InteractionTimeline, useChannelLabel, useKindLabel } from "./interaction-timeline";

function InteractionForm({
  accountId,
  contacts,
  onCreate,
}: {
  accountId: string;
  contacts: Contact[];
  onCreate: (input: CreateInteractionInput) => Promise<void>;
}) {
  const { t } = useLingui();
  const kindLabel = useKindLabel();
  const channelLabel = useChannelLabel();
  const [kind, setKind] = useState<InteractionKind>("call");
  const [channel, setChannel] = useState<InteractionChannel | "">("");
  const [contactId, setContactId] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await onCreate({
        accountId,
        kind,
        ...(channel ? { channel } : {}),
        ...(contactId ? { contactId } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setNote("");
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <NativeSelect
        aria-label={t`Type`}
        value={kind}
        onChange={(event) => setKind(event.target.value as InteractionKind)}
      >
        {INTERACTION_KINDS.map((value) => (
          <NativeSelectOption key={value} value={value}>
            {kindLabel(value)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label={t`Channel`}
        value={channel}
        onChange={(event) => setChannel(event.target.value as InteractionChannel | "")}
      >
        <NativeSelectOption value="">—</NativeSelectOption>
        {INTERACTION_CHANNELS.map((value) => (
          <NativeSelectOption key={value} value={value}>
            {channelLabel(value)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {contacts.length > 0 ? (
        <NativeSelect
          aria-label={t`Contact`}
          value={contactId}
          onChange={(event) => setContactId(event.target.value)}
        >
          <NativeSelectOption value="">—</NativeSelectOption>
          {contacts.map((contact) => (
            <NativeSelectOption key={contact.id} value={contact.id}>
              {contact.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ) : null}
      <Input
        aria-label={t`Note`}
        placeholder={t`Note`}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        className="min-w-40 flex-1"
      />
      <Button type="submit" variant="outline" size="sm" disabled={saving}>
        <Trans>Add</Trans>
      </Button>
      {failed ? (
        <p role="alert" className="w-full text-[13px] text-destructive">
          <Trans>Couldn't save. Try again.</Trans>
        </p>
      ) : null}
    </form>
  );
}

/** The touches with this account as a timeline, and a form to record one (not on an archived account). */
export function AccountInteractions({
  accountId,
  interactions,
  contacts,
  archived,
  onCreate,
  sources,
}: {
  accountId: string;
  interactions: Interaction[];
  contacts: Contact[];
  archived: boolean;
  onCreate: (input: CreateInteractionInput) => Promise<void>;
  /** Connectors a record came from, drawn beside the timeline. */
  sources?: readonly { name: string; slug: string }[];
}) {
  return (
    <>
      {archived ? null : (
        <InteractionForm accountId={accountId} contacts={contacts} onCreate={onCreate} />
      )}
      {interactions.length === 0 && !sources?.length ? (
        <SectionEmpty>
          <Trans>No interactions</Trans>
        </SectionEmpty>
      ) : (
        <InteractionTimeline interactions={interactions} contacts={contacts} sources={sources} />
      )}
    </>
  );
}
