import type { SignalType } from "@althius/core/signal-catalog";
import { signalCollector } from "@althius/core/signal-catalog";
import { useLingui } from "@lingui/react/macro";
import { useLocalizedSignals } from "./localized-signals";
import type { MonitorTargetAccount } from "./use-signal-overview";

/** How far back a search for postings looks: the hours or days, or since the last run. */
export const SEARCH_WINDOWS = ["last-run", "24h", "48h", "72h", "7d", "30d"] as const;
export type SearchWindow = (typeof SEARCH_WINDOWS)[number];

/** What narrows a search for job openings: how recent, and one job in particular. */
export interface SignalSearchOptions {
  window: SearchWindow;
  /** A job title or area to look for, empty for any. */
  role: string;
}

export const DEFAULT_SEARCH_OPTIONS: SignalSearchOptions = { window: "last-run", role: "" };

/** The signals the recency and the job title apply to. */
export const hasSearchOptions = (type: { id: string }) => type.id === "vagas";

const WINDOW_HOURS: Record<Exclude<SearchWindow, "last-run">, number> = {
  "24h": 24,
  "48h": 48,
  "72h": 72,
  "7d": 7 * 24,
  "30d": 30 * 24,
};

/**
 * What the bot is asked to do each time the monitor runs. Visible text stays natural; tool ids and field names
 * go only in agentContext for the model.
 */
export function useMonitorPrompt() {
  const { t } = useLingui();
  const { localizeType } = useLocalizedSignals();
  return (
    type: SignalType,
    kindIds: readonly string[],
    selectedAccounts: readonly MonitorTargetAccount[] = [],
    options: SignalSearchOptions = DEFAULT_SEARCH_OPTIONS,
  ) => {
    const loc = localizeType(type);
    const narrowed = hasSearchOptions(type);
    const role = narrowed ? options.role.trim().slice(0, 120) : "";
    const hours = narrowed && options.window !== "last-run" ? WINDOW_HOURS[options.window] : null;
    const windowText =
      hours === null
        ? ""
        : hours > 72
          ? t`Only count what was published in the last ${hours / 24} days.`
          : t`Only count what was published in the last ${hours} hours.`;
    const roleText = role ? t`Only for this job: ${role}.` : "";
    const narrowContext = [
      role ? `Pass topic "${role}" to signal_collect so it searches for that job.` : "",
      hours === null
        ? ""
        : `Keep only items whose publishedAt is within the last ${hours} hours; ignore older ones.`,
    ].filter(Boolean);
    const hasSpecificAccounts = selectedAccounts.length > 0;
    const accountNames = selectedAccounts.map((item) => item.name).join(", ");
    const accountScopeContext = hasSpecificAccounts
      ? `Restrict this routine strictly to these accountIds: ${selectedAccounts.map((item) => `"${item.id}"`).join(", ")} (${accountNames}). Do not scan other accounts.`
      : "Go through the accounts with account_list.";
    const intro = hasSpecificAccounts
      ? t`Monitor this buying signal for the selected accounts (${accountNames}): ${loc.name}. ${loc.description}`
      : t`Monitor this buying signal for the accounts in my account list: ${loc.name}. ${loc.description}`;
    const collector = signalCollector(type.id);
    if (collector.kind === "active-probe") {
      return {
        text: [
          intro,
          t`Score the pending WhatsApp tests: mark replies that look like a bot or auto-responder (instant generic greeting, a "digite 1" menu, canned text, nothing about what was asked, repeated templates) and what gave it away, whether a reply used the specifics of the question, the quality of the answer from 1 to 5, whether the answer was conversive (it asked about the need or offered a quote, a visit or a next step) or only simple, and a one-line summary. A bot answering, a slow human or a generic answer make the company a good prospect: say so in the summary.`,
          t`Then, within what is left this month, draft one short natural WhatsApp test per account in Portuguese that a real customer of that company would send about its product or service. Never mention Althius or sales. Numbers without WhatsApp are skipped for free. A person approves each test before it is sent, so tell me how many drafts are waiting and how many numbers had no WhatsApp.`,
        ].join("\n\n"),
        agentContext: [
          ...(hasSpecificAccounts ? [accountScopeContext] : []),
          "First call probe_pending and score each test with probe_score using the fields above.",
          "Then call probe_candidates and draft each test with probe_propose.",
        ].join("\n"),
      };
    }
    if (collector.sources.length > 0) {
      const typeIds = (kindIds.length > 0 ? kindIds : [type.id]).map((id) => `"${id}"`).join(", ");
      return {
        text: [
          intro,
          hasSpecificAccounts
            ? t`Check each selected account on the web and collect evidence for this signal (add its LinkedIn, Instagram or Facebook when you know them). Record only what really shows this signal since the last run, and tell me how many you recorded.`
            : t`Go through the accounts in my list. For each one, collect evidence for this signal (add its LinkedIn, Instagram or Facebook when you know them). Record only what really shows this signal since the last run, and tell me how many you recorded.`,
          [windowText, roleText].filter(Boolean).join(" "),
        ]
          .filter(Boolean)
          .join("\n\n"),
        agentContext: [
          accountScopeContext,
          `For each one, call signal_collect once for each typeId in ${typeIds} with the accountId (add its LinkedIn, Instagram or Facebook when you know them).`,
          ...narrowContext,
          "Read the evidence it returns and record with signal_add only what really shows this signal since the last run, passing typeId, evidenceUrl, snippet, publishedAt, confidence and dedupeKey.",
        ].join("\n"),
      };
    }
    return {
      text: [
        intro,
        hasSpecificAccounts
          ? t`Search the web for each selected account, check whether the signal happened since the last run, and record each new one with a short phrase and its source. Skip what is already recorded, and tell me how many you recorded.`
          : t`Go through the accounts in my list, check whether the signal happened since the last run, and record each new one with a short phrase and its source. Skip what is already recorded, and tell me how many you recorded.`,
      ].join("\n\n"),
      agentContext: [
        accountScopeContext,
        "Record each new signal with signal_add (accountId, a short phrase, the source). Skip what is already recorded.",
      ].join("\n"),
    };
  };
}
