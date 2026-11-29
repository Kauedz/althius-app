import type { Sequence, SequenceStatus } from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { useState } from "react";
import type { SequenceAction } from "../../lib/sequences/use-sequences";

/** What a person can do with a sequence in each status; a bot can only propose. */
const ACTIONS: Record<SequenceStatus, SequenceAction[]> = {
  proposed: ["approve", "reject"],
  active: ["pause", "end"],
  paused: ["resume", "end"],
  ended: ["delete"],
};

/** The decisions a sequence's status allows, as buttons; anything given as children sits after them. */
export function SequenceActions({
  sequence,
  onAction,
  disabled = false,
  quiet = false,
  nowrap = false,
  children,
}: {
  sequence: Pick<Sequence, "id" | "status" | "pauseReason">;
  onAction: (action: SequenceAction, id: string) => Promise<void>;
  /** Holds every decision, for example while the page has changes that were not saved. */
  disabled?: boolean;
  /** No pink action: for lists, where the screen already has its one primary. */
  quiet?: boolean;
  /** Keeps the decisions side by side on one line, for a table row that must stay slim. */
  nowrap?: boolean;
  children?: ReactNode;
}) {
  const { t } = useLingui();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Deleting cannot be undone, so it asks once more.
  const [confirming, setConfirming] = useState(false);
  const actions = ACTIONS[sequence.status];
  if (actions.length === 0 && !children) return null;
  const labels: Record<SequenceAction, string> = {
    approve: t`Approve`,
    reject: t`Reject`,
    pause: t`Pause`,
    // After an interaction, going on means taking the Yes path.
    resume: sequence.pauseReason === "replied" ? t`Continue` : t`Resume`,
    end: t`End`,
    delete: t`Delete`,
  };
  const archived = sequence.pauseReason === "account_archived";

  async function run(action: SequenceAction) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onAction(action, sequence.id);
      setConfirming(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("flex items-center gap-2", !nowrap && "flex-wrap")}>
      {confirming ? (
        <>
          <Button
            size="sm"
            variant="destructive"
            disabled={disabled || busy}
            onClick={() => void run("delete")}
          >
            {t`Delete for good`}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming(false)}>
            {t`Cancel`}
          </Button>
        </>
      ) : (
        actions.map((action, index) => (
          <Button
            key={action}
            size="sm"
            variant={action !== "delete" && index === 0 && !quiet ? "default" : "outline"}
            className="rounded-full"
            disabled={disabled || busy || (action === "resume" && archived)}
            onClick={() => (action === "delete" ? setConfirming(true) : void run(action))}
          >
            {labels[action]}
          </Button>
        ))
      )}
      {children}
      {failed ? (
        <p role="alert" className="text-[13px] text-destructive">
          {t`Couldn't do it. Try again.`}
        </p>
      ) : null}
    </div>
  );
}
