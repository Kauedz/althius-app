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
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

type Phase = "reading" | "ready" | "importing" | "done" | "failed";

/**
 * Brings the companies of a connected CRM in, a batch at a time. The batch is read first, correlated against
 * Receita / Discovery and counted (new, already here, unmatched/B2C), and only a yes writes anything.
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
    options: { cursor?: string | undefined; dryRun: boolean; includeUnmatched?: boolean },
  ) => Promise<ImportFromCrmResult>;
}) {
  const { t } = useLingui();
  const checkboxId = useId();
  const [connectionId, setConnectionId] = useState("");
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>("reading");
  const [result, setResult] = useState<ImportFromCrmResult | null>(null);
  const [includeUnmatched, setIncludeUnmatched] = useState(false);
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
    setIncludeUnmatched(false);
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

  const unmatchedCount = result?.receitaUnmatched ?? 0;
  const matchedCount = result?.receitaMatched ?? 0;
  const hasReceitaInfo =
    result !== null &&
    (result.receitaMatched !== undefined || result.receitaUnmatched !== undefined);
  const effectiveNewToImport =
    hasReceitaInfo && unmatchedCount > 0 && !includeUnmatched
      ? Math.max(0, (result?.created ?? 0) - unmatchedCount)
      : (result?.created ?? 0);

  async function bringIn() {
    setPhase("importing");
    try {
      const options =
        unmatchedCount > 0
          ? { cursor, dryRun: false, includeUnmatched }
          : { cursor, dryRun: false };
      setResult(await importer.current(chosen, options));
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
      setIncludeUnmatched(false);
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
        <div aria-live="polite" className="flex flex-col gap-2 text-sm">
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
              {phase === "ready" && matchedCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
                  <span>{t`${matchedCount} confirmed in Receita`}</span>
                </span>
              ) : null}
              {phase === "ready" && unmatchedCount > 0 ? (
                <div className="rounded-lg border border-warning/40 bg-warning/5 p-2.5 text-xs">
                  <div className="flex items-start gap-2">
                    <AlertTriangle
                      className="mt-0.5 size-3.5 shrink-0 text-warning"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="font-medium text-foreground">
                        {t`${unmatchedCount} not found or inactive in Receita`}
                      </p>
                      {result.unmatchedNames && result.unmatchedNames.length > 0 ? (
                        <p className="truncate text-[11px] text-muted-foreground">
                          {result.unmatchedNames.slice(0, 5).join(", ")}
                        </p>
                      ) : null}
                      <div className="flex items-center gap-2 pt-0.5">
                        <input
                          id={checkboxId}
                          type="checkbox"
                          data-testid="crm-import-include-unmatched"
                          checked={includeUnmatched}
                          onChange={(event) => setIncludeUnmatched(event.target.checked)}
                          className="size-3.5 rounded border-border accent-primary"
                        />
                        <label htmlFor={checkboxId} className="cursor-pointer text-foreground">
                          <Trans>Import anyway (B2C / no active Receita record)</Trans>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
        <DialogFooter>
          {phase === "done" && result?.next ? (
            <Button onClick={() => setCursor(result.next ?? undefined)}>
              <Trans>Next batch</Trans>
            </Button>
          ) : null}
          {phase === "ready" && result && effectiveNewToImport + result.existing > 0 ? (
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
