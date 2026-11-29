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

/** Asks before a search spends past the person's own monthly credit limit; the words of the limit come from the server. */
export function OverLimitDialog({
  message,
  onConfirm,
  onCancel,
}: {
  /** What the server said about the limit; null while there is nothing to ask. */
  message: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useLingui();
  return (
    <AlertDialog open={message !== null} onOpenChange={(open) => (open ? undefined : onCancel())}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t`This search is over your monthly limit`}</AlertDialogTitle>
          <AlertDialogDescription>
            {message || t`It spends more credits than your limit for the month allows.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>
            <Trans>Cancel</Trans>
          </AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            <Trans>Search anyway</Trans>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
