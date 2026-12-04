// W2c: "Cadência de uma empresa" no editor de workflows. Lê a cadência da empresa dos dados de sequências que já
// existem (TargetSequence / TargetSequenceStep) e a desenha como nós; ao salvar, grava de volta canal, tipo de
// LinkedIn e dias de espera dos passos que mudaram. Nada é enviado por aqui.
import type { Sequence, WorkflowGraph } from "@althius/contracts";
import { cadenceGraphStepPatches, sequenceToCadenceGraph } from "@althius/contracts";
import { Badge, Button, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Building2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { rpc } from "../../lib/rpc";

export function useSequencesList() {
  return useQuery({
    queryKey: ["workflows", "sequences"],
    queryFn: () => rpc.sequences.list({}),
    staleTime: 30_000,
  });
}

/** Picks a company cadence to draw on the canvas. */
export function CadencePicker({
  onPick,
  onClose,
}: {
  onPick: (sequence: Sequence) => void;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const sequences = useSequencesList();
  const [chosen, setChosen] = useState("");
  const live = (sequences.data ?? []).filter((sequence) => sequence.status !== "ended");
  return (
    <div
      className="wfc-hud absolute start-4 top-4 z-10 flex w-80 max-w-[calc(100%-2rem)] flex-col items-stretch gap-2 p-3"
      data-wfc-portal
      data-testid="workflow-cadence-picker"
    >
      <div className="flex items-center gap-2">
        <Building2 className="size-4 text-muted-foreground" aria-hidden="true" />
        <span className="flex-1 text-[13px] font-medium text-foreground">{t`Company cadence`}</span>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={t`Close`}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <p className="text-[12px] text-muted-foreground">
        {t`Choose a company to see its cadence as steps on the canvas.`}
      </p>
      {sequences.isPending ? (
        <p className="text-[12px] text-muted-foreground">{t`Loading…`}</p>
      ) : live.length === 0 ? (
        <p className="text-[12px] text-muted-foreground">
          {t`No company has a cadence yet. Cadences appear here when Orbe prepares them for a company.`}
        </p>
      ) : (
        <>
          <NativeSelect
            aria-label={t`Company`}
            value={chosen}
            onChange={(event) => setChosen(event.target.value)}
          >
            <NativeSelectOption value="">{t`Choose a company`}</NativeSelectOption>
            {live.map((sequence) => (
              <NativeSelectOption key={sequence.id} value={sequence.id}>
                {sequence.accountName} · {sequence.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Button
            type="button"
            size="sm"
            disabled={!chosen}
            onClick={() => {
              const sequence = live.find((candidate) => candidate.id === chosen);
              if (sequence) onPick(sequence);
            }}
          >
            {t`Show on the canvas`}
          </Button>
        </>
      )}
    </div>
  );
}

const STATUS_KEY = {
  proposed: "proposed",
  active: "active",
  paused: "paused",
  ended: "ended",
} as const;

/** The company whose cadence is on the canvas, with a save back to its sequence. */
export function CadenceStatus({
  sequenceId,
  graph,
  onClose,
}: {
  sequenceId: string;
  graph: WorkflowGraph;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const sequences = useSequencesList();
  const sequence = sequences.data?.find((candidate) => candidate.id === sequenceId);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const statusLabels = {
    proposed: t`Waiting for approval`,
    active: t`Cadence active`,
    paused: t`Cadence paused`,
    ended: t`Ended`,
  } as const;

  useEffect(() => setMessage(null), [graph]);

  if (!sequence) return null;
  const patches = cadenceGraphStepPatches(graph, sequence);

  async function save() {
    if (!sequence || saving) return;
    setSaving(true);
    try {
      const byId = new Map(patches.map((patch) => [patch.stepId, patch]));
      const steps = [...sequence.steps]
        .sort((a, b) => a.order - b.order)
        .map((step) => {
          const patch = byId.get(step.id);
          return {
            channel: patch?.channel ?? step.channel,
            linkedinKind: patch?.linkedinKind ?? step.linkedinKind,
            ...(step.contactId ? { contactId: step.contactId } : {}),
            delayDays: patch?.delayDays ?? step.delayDays,
            title: step.title,
            ...((patch?.channel ?? step.channel) === "email" && !step.subject
              ? { subject: step.title }
              : step.subject
                ? { subject: step.subject }
                : {}),
            body: step.body,
            ...(step.condition ? { condition: step.condition } : {}),
            ...(step.branch ? { branch: step.branch } : {}),
          };
        });
      await rpc.sequences.update({ id: sequence.id, steps });
      await sequences.refetch();
      setMessage(t`Cadence saved for this company.`);
    } catch {
      setMessage(t`Could not save the cadence.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="wfc-hud absolute start-4 top-4 z-10 flex max-w-[calc(100%-2rem)] items-center gap-2 px-3 py-2"
      data-wfc-portal
      data-testid="workflow-cadence-status"
    >
      <Building2 className="size-4 text-muted-foreground" aria-hidden="true" />
      <span className="text-[13px] text-foreground">{sequence.accountName}</span>
      <Badge variant="secondary" className="text-[11px]">
        {statusLabels[STATUS_KEY[sequence.status]]}
      </Badge>
      {patches.length > 0 ? (
        <Button type="button" size="sm" disabled={saving} onClick={() => void save()}>
          {t`Save to the company cadence`}
        </Button>
      ) : null}
      {message ? <span className="text-[12px] text-muted-foreground">{message}</span> : null}
      <Button type="button" size="icon-xs" variant="ghost" aria-label={t`Close`} onClick={onClose}>
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}

export { sequenceToCadenceGraph };
