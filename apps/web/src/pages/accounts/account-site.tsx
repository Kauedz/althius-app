import { Button, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { type FormEvent, useState } from "react";

const ICON = { size: 14, strokeWidth: 1.8, "aria-hidden": true } as const;

/**
 * The account's site in its header: a link when it has one, with the way to change or remove it, and a way to add
 * one when it has none. The server decides whether the address is a site and whether another account has it.
 */
export function AccountSite({
  domain,
  archived = false,
  onSave,
}: {
  domain: string | null;
  archived?: boolean;
  onSave: (domain: string | null) => Promise<void>;
}) {
  const { t } = useLingui();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run(next: string | null) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSave(next);
      setEditing(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = draft.trim();
    if (value === (domain ?? "")) {
      setEditing(false);
      return;
    }
    void run(value || null);
  }

  if (editing) {
    return (
      <form onSubmit={submit} className="flex min-w-0 flex-wrap items-center gap-1.5">
        <Input
          autoFocus
          aria-label={t`Site`}
          placeholder="acme.com"
          value={draft}
          disabled={busy}
          aria-invalid={failed}
          onChange={(event) => {
            setDraft(event.target.value);
            setFailed(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setEditing(false);
          }}
          className="h-7 w-52 min-w-0 max-w-full flex-1"
        />
        <Button
          type="submit"
          variant="ghost"
          size="icon-sm"
          disabled={busy}
          aria-label={t`Save site`}
        >
          <Check {...ICON} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t`Cancel`}
          onClick={() => setEditing(false)}
        >
          <X {...ICON} />
        </Button>
        {failed ? (
          <span role="alert" className="text-destructive">
            <Trans>That site can't be used.</Trans>
          </span>
        ) : null}
      </form>
    );
  }

  const edit = () => {
    setDraft(domain ?? "");
    setFailed(false);
    setEditing(true);
  };

  if (!domain) {
    return archived ? null : (
      <Button variant="ghost" size="sm" onClick={edit} className="-ml-2 h-7 text-muted-foreground">
        <Plus {...ICON} />
        <Trans>Add site</Trans>
      </Button>
    );
  }

  return (
    <span className="flex min-w-0 max-w-full items-center gap-0.5">
      <a
        href={`https://${domain}`}
        target="_blank"
        rel="noopener noreferrer"
        className="min-w-0 truncate underline underline-offset-3 hover:text-foreground"
      >
        {domain}
      </a>
      {archived ? null : (
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t`Edit site`}
            onClick={edit}
            className="shrink-0"
          >
            <Pencil {...ICON} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t`Remove site`}
            disabled={busy}
            className="shrink-0"
            onClick={() => void run(null)}
          >
            <Trash2 {...ICON} />
          </Button>
        </>
      )}
    </span>
  );
}
