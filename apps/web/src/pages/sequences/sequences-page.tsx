import type { SequenceStatus } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSenderAccounts } from "../../lib/sequences/use-sender-accounts";
import { useAccountChoices, useSequences } from "../../lib/sequences/use-sequences";
import { NewSequenceDialog } from "./new-sequence-dialog";
import { SenderAccounts } from "./sender-accounts";
import { SequenceRow } from "./sequence-row";

const ORDER: SequenceStatus[] = ["proposed", "active", "paused", "ended"];

/** Every sequence of the workspace, the ones waiting for a decision first. */
export function SequencesPage() {
  const { sequences, loading, error, act, create } = useSequences();
  const accounts = useAccountChoices();
  const senders = useSenderAccounts();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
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
          bridged={senders.bridged}
          bridge={senders.bridge}
          onBridgeConnected={() => void senders.reload()}
        />
      ) : null}
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus strokeWidth={1.8} className="size-4" aria-hidden="true" />
          <Trans>New sequence</Trans>
        </Button>
      </div>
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
          <SequenceRow key={sequence.id} sequence={sequence} onAction={act} />
        ))
      )}
      <NewSequenceDialog
        open={creating}
        onOpenChange={setCreating}
        accounts={accounts}
        onCreate={async (input) => {
          const created = await create(input);
          navigate(`/app/sequencias/${created.id}`);
        }}
      />
    </div>
  );
}
