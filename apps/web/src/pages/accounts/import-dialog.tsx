import type {
  ImportAccountsOutput,
  ImportRow,
  PreviewImportAccountsOutput,
} from "@althius/contracts";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { AlertTriangle, CheckCircle2, Download } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { downloadCsv } from "../../lib/accounts/csv";
import type { ImportProblem } from "../../lib/accounts/csv-import";
import { buildAccountsImportTemplateCsv, parseAccountsCsv } from "../../lib/accounts/csv-import";

function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/**
 * Unified Account + Nested Contacts CSV importer:
 * - Offers a downloadable `.csv` template (account + contact on the same line)
 * - Correlates rows against the Receita / Discovery base before saving (`onPreview`)
 * - Lets the user explicitly opt in to unmatched / inactive / B2C companies before writing
 */
export function ImportDialog({
  open,
  onOpenChange,
  onImport,
  onPreview,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (rows: ImportRow[]) => Promise<ImportAccountsOutput>;
  onPreview?: (rows: ImportRow[]) => Promise<PreviewImportAccountsOutput>;
}) {
  const { t } = useLingui();
  const checkboxId = useId();
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [problem, setProblem] = useState<ImportProblem | null>(null);
  const [preview, setPreview] = useState<PreviewImportAccountsOutput | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [includeUnmatched, setIncludeUnmatched] = useState(false);
  const [result, setResult] = useState<ImportAccountsOutput | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const problems: Record<ImportProblem, string> = {
    "empty-file": t`The file is empty.`,
    "missing-name-column": t`The file needs a Company or Name column.`,
    "too-many-rows": t`The file has more than 1000 rows.`,
  };
  const reasons: Record<string, string> = {
    "Missing name": t`Missing name`,
    "Invalid CNPJ": t`Invalid CNPJ`,
    "Invalid website": t`Invalid website`,
    "Name too long": t`Name too long`,
    "Contact name too long": t`Contact name too long`,
    "Contact without a name": t`Contact without a name`,
    "Invalid e-mail": t`Invalid e-mail`,
  };

  async function choose(file: File | undefined) {
    setResult(null);
    setFailed(false);
    setPreview(null);
    setIncludeUnmatched(false);
    if (!file) {
      setRows([]);
      setProblem(null);
      return;
    }
    const parsed = parseAccountsCsv(await readText(file));
    setRows(parsed.rows);
    setProblem(parsed.problems[0] ?? null);
    if (parsed.rows.length > 0 && onPreview) {
      setPreviewing(true);
      try {
        setPreview(await onPreview(parsed.rows));
      } catch {
        // Fall back to direct import if preview fails transiently.
        setPreview(null);
      } finally {
        setPreviewing(false);
      }
    }
  }

  const unmatchedItems = useMemo(
    () =>
      preview?.items.filter(
        (item) => item.status === "not_found_receita" || item.status === "receita_inactive",
      ) ?? [],
    [preview],
  );

  const invalidPreviewItems = useMemo(
    () => preview?.items.filter((item) => item.status === "invalid") ?? [],
    [preview],
  );

  const rowsToImport = useMemo(() => {
    if (!preview) return rows;
    return preview.items
      .filter((item) => {
        if (item.status === "receita_active" || item.status === "existing_account") return true;
        if (
          includeUnmatched &&
          (item.status === "not_found_receita" || item.status === "receita_inactive")
        ) {
          return true;
        }
        return false;
      })
      .map((item) => item.enrichedRow);
  }, [preview, rows, includeUnmatched]);

  async function submit() {
    if (rowsToImport.length === 0 || saving || previewing) return;
    setSaving(true);
    setFailed(false);
    try {
      setResult(await onImport(rowsToImport));
      setRows([]);
      setPreview(null);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  function handleOpenChange(next: boolean) {
    onOpenChange(next);
    if (!next) {
      setRows([]);
      setProblem(null);
      setPreview(null);
      setIncludeUnmatched(false);
      setResult(null);
      setFailed(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <Trans>Import CSV</Trans>
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label={t`CSV file`}
              onChange={(event) => void choose(event.target.files?.[0])}
              className="min-w-0 flex-1 text-sm file:mr-3 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-sm"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="import-download-template"
              onClick={() =>
                downloadCsv("modelo-importacao-contas.csv", buildAccountsImportTemplateCsv())
              }
              className="shrink-0 gap-1.5 rounded-full text-xs"
            >
              <Download className="size-3.5" aria-hidden="true" />
              <Trans>Download template (.csv)</Trans>
            </Button>
          </div>

          {problem ? (
            <p role="alert" className="text-[13px] text-destructive">
              {problems[problem]}
            </p>
          ) : null}

          {previewing ? (
            <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
              <Spinner className="size-3.5" aria-hidden="true" />
              <span>
                <Trans>Correlating with Receita & Discovery…</Trans>
              </span>
            </div>
          ) : null}

          {preview && !previewing ? (
            <div
              data-testid="import-preview-summary"
              className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                {preview.summary.receitaActive > 0 ? (
                  <Badge variant="secondary" className="gap-1 font-normal">
                    <CheckCircle2 className="size-3 text-success" aria-hidden="true" />
                    <span>{t`${preview.summary.receitaActive} confirmed in Receita`}</span>
                  </Badge>
                ) : null}
                {preview.summary.existingAccounts > 0 ? (
                  <Badge variant="outline" className="font-normal">
                    {t`${preview.summary.existingAccounts} already in My accounts`}
                  </Badge>
                ) : null}
                {preview.summary.contactsTotal > 0 ? (
                  <Badge variant="outline" className="font-normal">
                    {t`${preview.summary.contactsTotal} contacts linked`}
                  </Badge>
                ) : null}
              </div>

              {unmatchedItems.length > 0 ? (
                <div className="rounded-lg border border-warning/40 bg-warning/5 p-2.5">
                  <div className="flex items-start gap-2 text-foreground">
                    <AlertTriangle
                      className="mt-0.5 size-3.5 shrink-0 text-warning"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="font-medium">
                        {t`${unmatchedItems.length} not found or inactive in Receita`}
                      </p>
                      <ul className="max-h-24 space-y-0.5 overflow-auto text-[11px] text-muted-foreground">
                        {unmatchedItems.slice(0, 8).map((item) => (
                          <li key={item.row} className="truncate">
                            {item.inputName}
                            {item.reason ? ` — ${item.reason}` : ""}
                          </li>
                        ))}
                        {unmatchedItems.length > 8 ? (
                          <li>{t`+${unmatchedItems.length - 8} more`}</li>
                        ) : null}
                      </ul>
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          id={checkboxId}
                          type="checkbox"
                          data-testid="import-include-unmatched"
                          checked={includeUnmatched}
                          onChange={(event) => setIncludeUnmatched(event.target.checked)}
                          className="size-3.5 rounded border-border accent-primary"
                        />
                        <label
                          htmlFor={checkboxId}
                          className="cursor-pointer text-[12px] text-foreground"
                        >
                          <Trans>Import anyway (B2C / no active Receita record)</Trans>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {invalidPreviewItems.length > 0 ? (
                <div className="text-[11px] text-destructive">
                  <p className="font-medium">{t`${invalidPreviewItems.length} invalid rows skipped`}</p>
                  <ul className="mt-1 max-h-20 overflow-auto text-muted-foreground">
                    {invalidPreviewItems.slice(0, 6).map((item) => (
                      <li key={item.row}>
                        {t`Row ${item.row}: ${item.reason ? (reasons[item.reason] ?? item.reason) : ""}`}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}

          {failed ? (
            <p role="alert" className="text-[13px] text-destructive">
              <Trans>Couldn't import. Try again.</Trans>
            </p>
          ) : null}
          {result ? (
            <div className="flex flex-col gap-1 text-sm">
              <p>{t`${result.created} created`}</p>
              <p>{t`${result.existing} already existed`}</p>
              {result.contactsCreated + result.contactsExisting > 0 ? (
                <>
                  <p>{t`${result.contactsCreated} contacts created`}</p>
                  <p>{t`${result.contactsExisting} contacts already existed`}</p>
                </>
              ) : null}
              {result.rejected.length > 0 ? <p>{t`${result.rejected.length} rejected`}</p> : null}
              {result.rejected.length > 0 ? (
                <ul className="max-h-40 overflow-auto text-[13px] text-muted-foreground">
                  {result.rejected.map(({ row, reason }) => (
                    <li key={row}>{t`Row ${row}: ${reasons[reason] ?? reason}`}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
            <Trans>Close</Trans>
          </Button>
          <Button
            type="button"
            disabled={rowsToImport.length === 0 || saving || previewing}
            onClick={() => void submit()}
          >
            <Trans>Import</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
