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

/**
 * What a finished run did, in the past tense: the lines of "How I got here". Like {@link workStatusLabel} they say
 * what was done and never which tool, provider or model did it. Kinds that say nothing have no line.
 */
export function workStatusDoneLabel(status: WorkStatus): string | null {
  switch (status) {
    case "discovery":
      return t`Searched for companies`;
    case "company":
      return t`Looked up company data`;
    case "committee":
      return t`Built the buying committee`;
    case "contacts":
      return t`Enriched contacts`;
    case "jobs":
      return t`Analyzed job posts`;
    case "signals":
      return t`Collected signals`;
    case "accounts":
      return t`Organized accounts and contacts`;
    case "sequence":
      return t`Prepared the sequence`;
    case "message":
      return t`Prepared the message`;
    case "research":
      return t`Researched online`;
    case "ads":
      return t`Checked ads`;
    case "reviews":
      return t`Read reviews`;
    case "memory":
      return t`Recalled the conversation`;
    case "chart":
      return t`Built the chart`;
    case "files":
      return t`Organized the data`;
    case "thinking":
    case "writing":
    case "working":
      return null;
  }
}
