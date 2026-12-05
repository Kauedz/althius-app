// W3a: peças comuns da loja de conectores.
// Copiado do OpenBot: packages/ui/src/features/settings/ChannelParts.tsx (ChannelDisconnectDialog) e o padrão
// de ação com "busy" + aviso de falha dos painéis -> apps/web/src/pages/connectors/connector-parts.tsx
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  toast,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { errorText } from "../../lib/user-error";

/** Runs one change at a time and says so when the server refuses it. */
export function useConnectorAction(onChanged: () => Promise<void>) {
  const { t } = useLingui();
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      await onChanged();
    } catch (error) {
      toast.error(t`The change wasn't saved`, {
        description: errorText(error),
      });
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

/** Copiado do OpenBot: ChannelDisconnectDialog. */
export function DisconnectDialog({
  name,
  effect,
  onConfirm,
  onClose,
}: {
  name: string | null;
  effect: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useLingui();
  return (
    <AlertDialog open={name !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t`Disconnect ${name ?? ""}?`}</AlertDialogTitle>
          <AlertDialogDescription>{effect}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>
            <Trans>Keep connected</Trans>
          </AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            <Trans>Disconnect</Trans>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
