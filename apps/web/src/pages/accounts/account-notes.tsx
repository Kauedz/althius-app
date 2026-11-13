import type { AccountNote } from "@althius/contracts";
import { ACCOUNT_NOTE_MAX_LENGTH } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Textarea } from "@althius/ui-web/components/ui/textarea";
import { Trans, useLingui } from "@lingui/react/macro";
import { Pencil, RefreshCw, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { SectionEmpty } from "./account-section";

const ICON = { size: 14, strokeWidth: 1.8, "aria-hidden": true } as const;

function NoteRow({
  note,
  onEdit,
  onRemove,
}: {
  note: AccountNote;
  onEdit: (id: string, body: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  const { t, i18n } = useLingui();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [draft, setDraft] = useState(note.body);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await action();
      setEditing(false);
      setRemoving(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const who = [note.authorName, note.crmLabel].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-col gap-1 border-b border-border py-3 last:border-b-0">
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span className="min-w-0 truncate">
          {who ? <span className="font-medium text-foreground">{who}</span> : null}
          {who ? " · " : null}
          <time dateTime={note.occurredAt}>
            {new Date(note.occurredAt).toLocaleDateString(i18n?.locale, {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </time>
        </span>
        {note.editable && !editing ? (
          <span className="flex items-center gap-0.5">
            {removing ? (
              <>
                <Button
                  variant="destructive"
                  size="xs"
                  disabled={busy}
                  onClick={() => void run(() => onRemove(note.id))}
                >
                  <Trans>Remove</Trans>
                </Button>
                <Button variant="ghost" size="xs" onClick={() => setRemoving(false)}>
                  <Trans>Cancel</Trans>
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t`Edit note`}
                  onClick={() => {
                    setDraft(note.body);
                    setEditing(true);
                  }}
                >
                  <Pencil {...ICON} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t`Remove note`}
                  onClick={() => setRemoving(true)}
                >
                  <Trash2 {...ICON} />
                </Button>
              </>
            )}
          </span>
        ) : null}
      </div>
      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => onEdit(note.id, draft));
          }}
        >
          <Textarea
            aria-label={t`Note`}
            value={draft}
            maxLength={ACCOUNT_NOTE_MAX_LENGTH}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={busy || !draft.trim()}>
              <Trans>Save</Trans>
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
              <Trans>Cancel</Trans>
            </Button>
            {failed ? (
              <span role="alert" className="text-[13px] text-destructive">
                <Trans>Couldn't do that. Try again.</Trans>
              </span>
            ) : null}
          </div>
        </form>
      ) : (
        <p className="text-sm whitespace-pre-line">{note.body}</p>
      )}
      {failed && !editing ? (
        <span role="alert" className="text-[13px] text-destructive">
          <Trans>Couldn't do that. Try again.</Trans>
        </span>
      ) : null}
    </li>
  );
}

/**
 * What is written about the account, newest first: notes written here, which their author changes or removes, and the
 * ones read from the CRM it is in, which stay the CRM's. The CRM's can be read again with the button beside the box.
 */
export function AccountNotes({
  notes,
  archived,
  inCrm,
  onAdd,
  onEdit,
  onRemove,
  onRefresh,
}: {
  notes: AccountNote[];
  archived: boolean;
  /** The account is tied to a CRM, so its notes can be read again. */
  inCrm: boolean;
  onAdd: (body: string) => Promise<void>;
  onEdit: (id: string, body: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const { t } = useLingui();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await action();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!body) return;
    void run(async () => {
      await onAdd(body);
      setDraft("");
    });
  }

  return (
    <>
      {archived ? null : (
        <form onSubmit={submit} className="flex flex-col gap-2">
          <Textarea
            aria-label={t`Note`}
            placeholder={t`Write a note`}
            value={draft}
            maxLength={ACCOUNT_NOTE_MAX_LENGTH}
            onChange={(event) => {
              setDraft(event.target.value);
              setFailed(false);
            }}
          />
          <div className="flex items-center gap-2">
            <Button type="submit" variant="outline" size="sm" disabled={busy || !draft.trim()}>
              <Trans>Add</Trans>
            </Button>
            {inCrm ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t`Read the CRM's notes again`}
                disabled={busy}
                onClick={() => void run(onRefresh)}
              >
                <RefreshCw {...ICON} />
              </Button>
            ) : null}
            {failed ? (
              <span role="alert" className="text-[13px] text-destructive">
                <Trans>Couldn't do that. Try again.</Trans>
              </span>
            ) : null}
          </div>
        </form>
      )}
      {notes.length === 0 ? (
        <SectionEmpty>
          <Trans>No notes</Trans>
        </SectionEmpty>
      ) : (
        <ul className="flex flex-col">
          {notes.map((note) => (
            <NoteRow key={note.id} note={note} onEdit={onEdit} onRemove={onRemove} />
          ))}
        </ul>
      )}
    </>
  );
}
