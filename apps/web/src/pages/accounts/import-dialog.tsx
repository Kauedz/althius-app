import type { ImportAccountsOutput, ImportRow } from "@althius/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { type ImportProblem, parseAccountsCsv } from "../../lib/accounts/csv-import";

function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

/** Choose a CSV, see what it holds, import it, and read back what was created, kept and refused. */
export function ImportDialog({
  open,
  onOpenChange,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (rows: ImportRow[]) => Promise<ImportAccountsOutput>;
}) {
  const { t } = useLingui();
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [problem, setProblem] = useState<ImportProblem | null>(null);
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
    "Invalid website": t`Invalid website`,
    "Name too long": t`Name too long`,
    "Contact name too long": t`Contact name too long`,
    "Contact without a name": t`Contact without a name`,
    "Invalid e-mail": t`Invalid e-mail`,
  };

  async function choose(file: File | undefined) {
    setResult(null);
    setFailed(false);
    if (!file) {
      setRows([]);
      setProblem(null);
      return;
    }
    const parsed = parseAccountsCsv(await readText(file));
    setRows(parsed.rows);
    setProblem(parsed.problems[0] ?? null);
  }

  async function submit() {
    if (rows.length === 0 || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      setResult(await onImport(rows));
      setRows([]);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Import CSV</Trans>
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label={t`CSV file`}
            onChange={(event) => void choose(event.target.files?.[0])}
            className="text-sm file:mr-3 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-sm"
          />
          {problem ? (
            <p role="alert" className="text-[13px] text-destructive">
              {problems[problem]}
            </p>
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
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            <Trans>Close</Trans>
          </Button>
          <Button
            type="button"
            disabled={rows.length === 0 || saving}
            onClick={() => void submit()}
          >
            <Trans>Import</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
