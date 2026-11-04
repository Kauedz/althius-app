import type {
  Contact,
  CreateInteractionInput,
  Interaction,
  InteractionKind,
} from "@althius/contracts";
import { INTERACTION_KINDS } from "@althius/contracts";
import { Button, Input, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, useState } from "react";
import { SectionEmpty } from "./account-section";

function useKindLabel() {
  const { t } = useLingui();
  const labels: Record<InteractionKind, string> = {
    email_sent: t`Email sent`,
    email_received: t`Email received`,
    message_received: t`Message received`,
    message_sent: t`Message sent`,
    call: t`Call`,
    meeting: t`Meeting`,
  };
  return (kind: InteractionKind) => labels[kind];
}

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
  const [kind, setKind] = useState<InteractionKind>("call");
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

/** The touches with this account, newest first, and a form to record one (not on an archived account). */
export function AccountInteractions({
  accountId,
  interactions,
  contacts,
  archived,
  onCreate,
}: {
  accountId: string;
  interactions: Interaction[];
  contacts: Contact[];
  archived: boolean;
  onCreate: (input: CreateInteractionInput) => Promise<void>;
}) {
  const kindLabel = useKindLabel();
  const names = new Map(contacts.map((contact) => [contact.id, contact.name]));
  return (
    <>
      {archived ? null : (
        <InteractionForm accountId={accountId} contacts={contacts} onCreate={onCreate} />
      )}
      {interactions.length === 0 ? (
        <SectionEmpty>
          <Trans>No interactions</Trans>
        </SectionEmpty>
      ) : (
        <ol className="flex flex-col gap-3 border-l border-border pl-4">
          {interactions.map((interaction) => {
            const contactName = interaction.contactId ? names.get(interaction.contactId) : null;
            return (
              <li key={interaction.id} className="flex flex-col gap-0.5">
                <p className="text-sm">
                  {kindLabel(interaction.kind)}
                  {contactName ? ` · ${contactName}` : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  <time dateTime={interaction.occurredAt}>
                    {new Date(interaction.occurredAt).toLocaleDateString()}
                  </time>
                  {interaction.note ? ` · ${interaction.note}` : ""}
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
