// W2d: "Abrir no quadro de workflows" na cadência da conta. Cria um workflow com a cadência da empresa desenhada
// (os mesmos dados de TargetSequence) e abre o editor nela. Nada é enviado e nenhum dado de sequência é apagado.
import { type Sequence, sequenceToCadenceGraph } from "@althius/contracts";
import { Button } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Workflow } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { rpc } from "../../lib/rpc";

export function AccountCadenceWorkflowLink({ sequence }: { sequence: Sequence }) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function open() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const created = await rpc.automations.create({
        name: t`Cadence: ${sequence.accountName}`,
        graph: sequenceToCadenceGraph(sequence),
      });
      navigate(`/app/workflows/${created.id}?sequence=${encodeURIComponent(sequence.id)}`);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        data-testid="account-open-cadence-workflow"
        onClick={() => void open()}
      >
        <Workflow aria-hidden="true" />
        {t`Open in the workflow canvas`}
      </Button>
      {failed ? (
        <span className="text-xs text-destructive">{t`Could not open the workflow.`}</span>
      ) : null}
    </span>
  );
}
