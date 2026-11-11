import type { WorkStatus } from "@althius/core";
import { t } from "@lingui/core/macro";

/**
 * The one place a work status becomes words on screen. It says what the bot is doing, never which
 * tool, provider or model is behind it. The English lines match WORK_STATUS_LINE in @althius/core.
 */
export function workStatusLabel(status: WorkStatus): string {
  switch (status) {
    case "thinking":
      return t`Thinking…`;
    case "writing":
      return t`Writing the reply…`;
    case "discovery":
      return t`Finding companies…`;
    case "company":
      return t`Looking up company data…`;
    case "committee":
      return t`Building the buying committee…`;
    case "contacts":
      return t`Enriching contacts…`;
    case "jobs":
      return t`Analyzing job posts…`;
    case "signals":
      return t`Collecting signals…`;
    case "accounts":
      return t`Organizing accounts and contacts…`;
    case "sequence":
      return t`Preparing the sequence…`;
    case "message":
      return t`Preparing the message…`;
    case "research":
      return t`Researching…`;
    case "ads":
      return t`Checking ads…`;
    case "reviews":
      return t`Reading reviews…`;
    case "memory":
      return t`Recalling the conversation…`;
    case "chart":
      return t`Building the chart…`;
    case "files":
      return t`Organizing the data…`;
    case "working":
      return t`Working…`;
  }
}
