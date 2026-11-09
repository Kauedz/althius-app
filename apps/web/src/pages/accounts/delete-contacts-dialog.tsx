import type { Contact } from "@althius/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";

/**
 * Asks before contacts are removed for good. What they did stays in their company's history, and a sequence step that
 * was still waiting for one of them is skipped, so nothing is sent to someone who is no longer there.
 */
export function DeleteContactsDialog({
  contacts,
  onConfirm,
  onClose,
}: {
  /** The contacts to delete; none keeps the dialog closed. */
  contacts: readonly Contact[];
  onConfirm: (ids: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const first = contacts[0];
  const title =
    contacts.length === 1 && first
      ? t`Delete ${first.name}?`
      : t`Delete ${contacts.length} contacts?`;

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onConfirm(contacts.map((contact) => contact.id));
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog
      open={contacts.length > 0}
      onOpenChange={(open) => {
        if (!open && !busy) {
          setFailed(false);
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>
            <Trans>
              This can't be undone. What they did stays in the company's history, and sequence steps
              still waiting for them are skipped.
            </Trans>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {failed ? (
          <p role="alert" className="text-sm text-destructive">
            <Trans>Couldn't delete. Try again.</Trans>
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>
            <Trans>Cancel</Trans>
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={(event) => {
              // The dialog stays up until the delete has finished or failed.
              event.preventDefault();
              void confirm();
            }}
          >
            <Trans>Delete</Trans>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
