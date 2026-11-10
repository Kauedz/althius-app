import type { ToolStepKind } from "@althius/core";
import { t } from "./i18n";

export function toolStepLabel(kind: ToolStepKind): string {
  switch (kind) {
    case "company":
      return t("Looking up company data…");
    case "jobs":
      return t("Analyzing job posts…");
    case "ads":
      return t("Checking ads…");
    case "reviews":
      return t("Reading reviews…");
    case "contacts":
      return t("Enriching contacts…");
    case "signals":
      return t("Collecting signals…");
    case "message":
      return t("Preparing the message…");
    case "memory":
      return t("Recalling the conversation…");
    case "chart":
      return t("Building the chart…");
    case "files":
      return t("Organizing the data…");
    default:
      return t("Working…");
  }
}
