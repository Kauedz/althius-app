import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { type ReactNode, useId, useState } from "react";

/**
 * The data-responsibility term shown before a company becomes an account. Agreeing is recorded each time; the box
 * asks not to be shown it again, until the term changes. The wording is the lawyers' to approve.
 */
export function LgpdDialog({
  open,
  title,
  onAgree,
  onCancel,
}: {
  open: boolean;
  /** What the term is for; the one that turns a company into an account when none is given. */
  title?: ReactNode;
  onAgree: (remember: boolean) => Promise<void>;
  onCancel: () => void;
}) {
  const boxId = useId();
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function agree() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onAgree(remember);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onCancel())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title ?? <Trans>Before it becomes an account</Trans>}</DialogTitle>
        </DialogHeader>
        <p className="text-sm">
          <Trans>
            You are responsible for the personal data you add to Althius, including having a legal
            basis for it under the LGPD (Lei 13.709/2018). Althius is only the channel that handles
            it on your instructions.
          </Trans>
        </p>
        <div className="flex items-center gap-2 text-sm">
          <Checkbox
            id={boxId}
            checked={remember}
            onCheckedChange={(value) => setRemember(value === true)}
          />
          <label htmlFor={boxId}>
            <Trans>Don't show this again</Trans>
          </label>
        </div>
        {failed ? (
          <p role="alert" className="text-[13px] text-destructive">
            <Trans>Couldn't do that. Try again.</Trans>
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onCancel}>
            <Trans>Cancel</Trans>
          </Button>
          <Button disabled={busy} onClick={() => void agree()}>
            <Trans>Agree</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
