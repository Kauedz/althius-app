import { Trans } from "@lingui/react/macro";
import type { SequenceStatus } from "@rakazo/contracts";
import { useSenderAccounts } from "../../lib/sequences/use-sender-accounts";
import { useSequences } from "../../lib/sequences/use-sequences";
import { SenderAccounts } from "./sender-accounts";
import { SequenceCard } from "./sequence-card";

const ORDER: SequenceStatus[] = ["proposed", "active", "paused", "ended"];

/** Every sequence of the workspace, the ones waiting for a decision first. */
export function SequencesPage() {
  const { sequences, loading, error, act, edit } = useSequences();
  const senders = useSenderAccounts();
  const sorted = [...sequences].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-6 pb-6">
      {senders.setup ? (
        <SenderAccounts
          accounts={senders.accounts}
          setup={senders.setup}
          onConnect={senders.connect}
          onDisconnect={senders.disconnect}
          onSaveCredentials={senders.saveCredentials}
        />
      ) : null}
      {error ? (
        <p className="text-sm text-muted-foreground">
          <Trans>Couldn't load the sequences</Trans>
        </p>
      ) : !loading && sorted.length === 0 ? (
        <p className="font-hand text-lg text-muted-foreground">
          <Trans>No sequences yet</Trans>
        </p>
      ) : (
        sorted.map((sequence) => (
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
