import { Trans } from "@lingui/react/macro";
import { useSequences } from "../../lib/sequences/use-sequences";
import { SequenceCard } from "../sequences/sequence-card";

/** What the bots proposed and only goes ahead with a person's ok: for now, outreach sequences. */
export function ApprovalsPage() {
  const { sequences, loading, error, act, edit } = useSequences({ status: "proposed" });
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-6 pb-6">
      {error ? (
        <p className="text-sm text-muted-foreground">
          <Trans>Couldn't load the approvals</Trans>
        </p>
      ) : !loading && sequences.length === 0 ? (
        <p className="font-hand text-lg text-muted-foreground">
          <Trans>Nothing waiting for you</Trans>
        </p>
      ) : (
        sequences.map((sequence) => (
          <SequenceCard
            key={sequence.id}
            sequence={sequence}
            onAction={act}
            onEdit={edit}
            showAccount
          />
        ))
      )}
    </div>
  );
}
