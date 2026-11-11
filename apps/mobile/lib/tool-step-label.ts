import type { ToolStepKind } from "@althius/core";
import { WORK_STATUS_LINE } from "@althius/core";
import { t } from "./i18n";

/** The friendly line for a status. The lines live in one place, shared with the web app. */
export function toolStepLabel(kind: ToolStepKind): string {
  return t(WORK_STATUS_LINE[kind]);
}
