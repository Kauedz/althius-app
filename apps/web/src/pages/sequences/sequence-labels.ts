import type {
  LinkedinKind,
  Sequence,
  SequenceBranch,
  SequenceChannel,
  SequenceCondition,
  SequenceStatus,
} from "@althius/contracts";
import { useLingui } from "@lingui/react/macro";

export function useChannelLabels(): Record<SequenceChannel, string> {
  const { t } = useLingui();
  return { email: t`Email`, linkedin: t`LinkedIn`, whatsapp: t`WhatsApp` };
}

export function useConditionLabels(): Record<SequenceCondition, string> {
  const { t } = useLingui();
  return {
    connection_accepted: t`Accepted the invitation?`,
    replied: t`Replied?`,
    opened: t`Opened the message?`,
  };
}

export function useBranchLabels(): Record<SequenceBranch, string> {
  const { t } = useLingui();
  return { yes: t`Yes`, no: t`No` };
}

export function useLinkedinKindLabels(): Record<LinkedinKind, string> {
  const { t } = useLingui();
  return {
    message: t`Message`,
    connection: t`Connection request`,
    connection_note: t`Connection request with a note`,
  };
}

export function useStatusLabels(): Record<SequenceStatus, string> {
  const { t } = useLingui();
  return { proposed: t`Proposed`, active: t`Active`, paused: t`Paused`, ended: t`Ended` };
}

/** Why a sequence is paused or ended, when it was not the person's own pause or end. */
export function useSequenceNote(
  sequence: Pick<Sequence, "status" | "pauseReason" | "endedBy">,
): string | null {
  const { t } = useLingui();
  if (sequence.status === "paused") {
    if (sequence.pauseReason === "account_archived") return t`The account is archived`;
    if (sequence.pauseReason === "replied") return t`The contact replied`;
    if (sequence.pauseReason === "sender_lost") return t`The sender account needs attention`;
  }
  if (sequence.status === "ended") {
    if (sequence.endedBy === "rejected") return t`Rejected`;
    if (sequence.endedBy === "meeting") return t`Meeting booked`;
    if (sequence.endedBy === "completed") return t`Completed`;
    if (sequence.endedBy === "manual") return t`Ended manually`;
  }
  return null;
}
