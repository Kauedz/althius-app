import { Spinner } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSpaceQueries } from "../lib/query";
import { errorText } from "../lib/user-error";

export const SPREADSHEET_PREVIEW_MIME_TYPES = new Set([
  "text/csv",
  "application/csv",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

export function isSpreadsheetPreviewMimeType(mimeType: string): boolean {
  return SPREADSHEET_PREVIEW_MIME_TYPES.has(mimeType);
}

export function SpreadsheetPreview({ artifactId }: { artifactId: string }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [selectedSheet, setSelectedSheet] = useState<string | undefined>(undefined);
  const previewQuery = useQuery(
    queries.artifacts.previewTable.queryOptions({
      input: selectedSheet ? { artifactId, sheet: selectedSheet } : { artifactId },
    }),
  );

  if (previewQuery.isPending) {
    return (
      <div className="grid h-full min-h-[200px] place-items-center text-muted-foreground">
        <Spinner aria-label={t`Loading preview…`} />
      </div>
    );
  }

  if (previewQuery.isError || !previewQuery.data) {
    return (
      <div className="m-5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-destructive">
        {errorText(previewQuery.error, t`Could not preview this spreadsheet.`)}
      </div>
    );
  }

  const { sheets, activeSheet, headers, rows, totalRows, truncated } = previewQuery.data;

  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      {sheets.length > 1 ? (
        <div
          role="tablist"
          aria-label={t`Sheets`}
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-border bg-muted/30 px-4 py-2"
        >
          {sheets.map((sheet) => {
            const active = sheet === activeSheet;
            return (
              <button
                key={sheet}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedSheet(sheet)}
                className={`rounded-md px-2.5 py-1 text-[12.5px] font-medium transition-colors ${
                  active
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {sheet}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto">
        {headers.length === 0 && rows.length === 0 ? (
          <div className="grid h-full min-h-[160px] place-items-center px-6 text-sm text-muted-foreground">
            <Trans>This sheet has no rows yet.</Trans>
          </div>
        ) : (
          <table className="w-full border-collapse text-start text-[13px]">
            <thead className="sticky top-0 z-10 bg-muted/80 backdrop-blur-xs">
              <tr>
                {headers.map((header, colIdx) => (
                  <th
                    key={`${colIdx}-${header}`}
                    className="border-b border-e border-border px-3 py-2 text-start font-semibold whitespace-nowrap text-foreground last:border-e-0"
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIdx) => (
                <tr key={rowIdx} className="even:bg-muted/20 hover:bg-accent/40">
                  {headers.map((_, colIdx) => (
                    <td
                      key={colIdx}
                      className="max-w-[260px] truncate border-b border-e border-border/70 px-3 py-1.5 text-foreground last:border-e-0"
                      title={row[colIdx] ?? ""}
                    >
                      {row[colIdx] ?? ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {truncated ? (
        <div className="shrink-0 border-t border-border bg-muted/30 px-4 py-2 text-[12px] text-muted-foreground">
          <Trans>
            Showing the first {rows.length} of {totalRows} rows — download to view the full file.
          </Trans>
        </div>
      ) : null}
    </div>
  );
}
