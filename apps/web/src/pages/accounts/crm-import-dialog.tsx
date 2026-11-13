import type { CrmDestination, ImportFromCrmResult } from "@althius/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  NativeSelect,
  NativeSelectOption,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";

type Phase = "reading" | "ready" | "importing" | "done" | "failed";

/**
 * Brings the companies of a connected CRM in, a batch at a time. The batch is read first and counted (new, already
 * here, left out for sharing a name), and only a yes writes anything; a CRM bigger than a batch goes on from where it
 * stopped.
 */
export function CrmImportDialog({
  open,
  onOpenChange,
  destinations,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  destinations: CrmDestination[];
  onImport: (
    connectionId: string,
    options: { cursor?: string | undefined; dryRun: boolean },
  ) => Promise<ImportFromCrmResult>;
}) {
  const { t } = useLingui();
  const [connectionId, setConnectionId] = useState("");
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>("reading");
  const [result, setResult] = useState<ImportFromCrmResult | null>(null);
  const chosen = connectionId || destinations[0]?.id || "";
  // The caller's function changes every render; what to run is read when the effect does, not what re-runs it.
  const importer = useRef(onImport);
  importer.current = onImport;
  const label = destinations.find((destination) => destination.id === chosen)?.label ?? "";

  // Opening, choosing another CRM or going on to the next batch reads that batch and counts it.
  useEffect(() => {
    if (!open || !chosen) return;
    let current = true;
    setPhase("reading");
    setResult(null);
    importer.current(chosen, { cursor, dryRun: true }).then(
      (counted) => {
        if (!current) return;
        setResult(counted);
        setPhase("ready");
      },
      () => {
        if (current) setPhase("failed");
      },
    );
    return () => {
      current = false;
    };
  }, [open, chosen, cursor]);

  async function bringIn() {
    setPhase("importing");
    try {
      setResult(await importer.current(chosen, { cursor, dryRun: false }));
      setPhase("done");
    } catch {
      setPhase("failed");
    }
  }

  function close(next: boolean) {
    onOpenChange(next);
    if (!next) {
      setCursor(undefined);
      setConnectionId("");
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Import from {label}</Trans>
          </DialogTitle>
        </DialogHeader>
        {destinations.length > 1 ? (
          <NativeSelect
            aria-label={t`CRM`}
            value={chosen}
            onChange={(event) => {
              setCursor(undefined);
              setConnectionId(event.target.value);
            }}
          >
            {destinations.map((destination) => (
              <NativeSelectOption key={destination.id} value={destination.id}>
                {destination.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
        <div aria-live="polite" className="flex flex-col gap-1 text-sm">
          {phase === "reading" || phase === "importing" ? (
            <span className="text-muted-foreground">
              <Trans>Reading…</Trans>
            </span>
          ) : null}
          {phase === "failed" ? (
            <span role="alert" className="text-destructive">
              <Trans>Couldn't do that. Try again.</Trans>
            </span>
          ) : null}
          {result && (phase === "ready" || phase === "done") ? (
            <>
              <span>
                {phase === "done"
                  ? t`${result.created} companies imported`
                  : t`${result.created} new companies`}
              </span>
              <span className="text-muted-foreground">
                {t`${result.existing} already here`}
                {result.possible > 0 ? ` · ${t`${result.possible} left out, same name`}` : ""}
                {result.failed > 0 ? ` · ${t`${result.failed} failed`}` : ""}
              </span>
            </>
          ) : null}
        </div>
        <DialogFooter>
          {phase === "done" && result?.next ? (
            <Button onClick={() => setCursor(result.next ?? undefined)}>
              <Trans>Next batch</Trans>
            </Button>
          ) : null}
          {phase === "ready" && result && result.created + result.existing > 0 ? (
            <Button onClick={() => void bringIn()}>
              <Trans>Import</Trans>
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => close(false)}>
            <Trans>Close</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
