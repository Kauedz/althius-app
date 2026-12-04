import {
  AGENDA_FEATURE_ENABLED,
  disabledBuiltinToolSet,
  effectiveDisabledBuiltinTools,
  FLEET_TOOL_NAMES,
  FLEET_WRITE_TOOL_NAMES,
} from "@althius/contracts";
import { isBackgroundRunTrigger, isOwnerStartedRun } from "@althius/core";
import { builtinAgentTools } from "./builtin-tools.js";
import { selectCloudAgentTools } from "./cloud-agent-tools-select.js";
import { DATA_TOOL_NAMES_SET } from "./data-tools.js";
import { selectMemoryTools } from "./memory-tools.js";
import { filterImageReturningComputerTools } from "./model-vision.js";
import { PUBLISHED_PAGE_TOOL_NAMES_SET } from "./published-pages-tools.js";
import { filterBuiltinToolsForRun, filterBuiltinToolsForThread } from "./schedule-tools.js";
import { WORKFLOW_TOOL_NAMES_SET } from "./workflow-tools.js";

export const READ_ONLY_AGENT_TOOLS = new Set([
  "computer_observe",
  "computer_tool_status",
  "list_files",
  "list_fleet",
  "read_file",
  "read_history",
  "search_history",
  "request_takeover",
  "run_subagent",
  "task_catalog",
  "recall_memory",
  "search_memory",
  "memory_fact_search",
  "search_log_read",
  "schedule_list",
  "scratchpad_list",
  "board_tickets",
  "ticket_get",
  "account_list",
  "account_get",
  "always_on_status",
  "credits_balance",
  "descoberta_search",
  "descoberta_estimate",
  "open_app_view",
  "signal_list",
  "booking_calendar_list",
  "discovery_round_list",
  "contact_list",
  "interaction_list",
  "sequence_list",
  "content_calendar_list",
  "ads_overview",
  "probe_candidates",
  "probe_pending",
  "skill_read",
  "web_search",
  "web_fetch",
  "browser_snapshot",
  "data_describe",
  "data_sql",
  "list_secrets",
  "cloud_agent_status",
  "purchase_status",
  "workflow_list",
  "workflow_get",
  "provider_keys_list",
]);

/** Offered only to a user who connected a wallet. */
const PURCHASE_TOOL_NAMES = new Set(["request_purchase", "purchase_status", "paid_request"]);

export const BUILTIN_AGENT_TOOL_NAMES = new Set(builtinAgentTools.map((tool) => tool.name));

const FLEET_TOOL_NAMES_SET: ReadonlySet<string> = new Set(FLEET_TOOL_NAMES);

export const FLEET_WRITE_TOOL_NAMES_SET: ReadonlySet<string> = new Set(FLEET_WRITE_TOOL_NAMES);

/** Extended productivity & account batch tools gated by ASSISTANT_EXTENDED_TOOLS_ENABLED (off by default to keep 32k context budgets fitting). */
export const EXTENDED_ASSISTANT_TOOL_NAMES: ReadonlySet<string> = new Set([
  "account_next_step",
  "accounts_export",
  "accounts_import",
  "create_spreadsheet",
  "render_slides",
]);

/** Booking calendar tools gated behind the Agenda feature flag (off by default). */
export const BOOKING_TOOL_NAMES: ReadonlySet<string> = new Set([
  "booking_calendar_list",
  "booking_calendar_create",
]);

/**
 * What someone else's bot offers a person who is not its owner: thinking with the group, the
 * open web, and handing a task to another bot in the group. Everything else (the owner's computer,
 * files, memory, secrets, schedules, other bots and accounts) belongs to the owner.
 */
export const GUEST_TOOL_NAMES: ReadonlySet<string> = new Set([
  "ask_user",
  "web_search",
  "web_fetch",
  "handoff_to_bot",
]);

/**
 * The creation intro asks what the bot is for and records the answer on its own profile.
 * It must not act (shell, computer, scheduling, spawning another bot, ...) before the user
 * has said what it is for. Answering its question resumes it as the user's turn, with
 * every tool (see commitAnswerRunInput).
 */
const CREATED_RUN_TOOL_NAMES = new Set(["ask_user", "update_bot"]);

export function selectBuiltinToolsForRun(options: {
  agendaEnabled?: boolean;
  ticketBoardEnabled?: boolean;
  assistantExtendedToolsEnabled?: boolean;
  dataToolsEnabled?: boolean;
  publishedAppsEnabled?: boolean;
  marketingPostsEnabled?: boolean;
  /** The deployment runs workflows (Automações), so the bot may build and run them. */
  workflowsEnabled?: boolean;
  marketingAdsDashboardEnabled?: boolean;
  instagramEngagementEnabled?: boolean;
  /** See ExecutorDeps.removedBuiltinTools. */
  removedBuiltinTools?: ReadonlySet<string>;
  phoneCallsEnabled?: boolean;
  historyRetrievalEnabled?: boolean;
  graphicalToolsAllowed: boolean;
  /** Page browser tools need a graphical computer (Chrome), not model vision. */
  pageBrowserAllowed?: boolean;
  groupId: string | null;
  trigger: string;
  semanticMemoryEnabled: boolean;
  /** The configured provider can forget individual facts. */
  semanticMemoryForgets?: boolean;
  cloudAgentEnabled?: boolean;
  /** The run's user connected a payment wallet. */
  paymentWalletEnabled?: boolean;
  mediaImagesEnabled?: boolean;
  mediaVideoEnabled?: boolean;
  messagingChannelRun: boolean;
  /** True when the sender of a messaging channel message is verified as the bot owner. */
  messagingSenderIsOwner?: boolean;
  /** The run's person is not the bot's owner, so the owner's own tools and data stay out of reach. */
  guestRun?: boolean;
  /** Hanging up is only offered to a turn the caller spoke on a live call. */
  voiceCall?: boolean;
  /** Built-in names this bot turned off. Unknown names are ignored; removed tools are left out whatever this says, and hidden ones stay. */
  disabledBuiltinTools?: readonly string[];
  fleetManagement?: boolean;
  /** A follow-up run whose source message the user wrote. */
  followUpFromUser?: boolean;
  /** The person who started this run has their desktop connected (see userComputerOwner). */
  userComputer?: boolean;
}) {
  const disabled = effectiveDisabledBuiltinTools(
    disabledBuiltinToolSet(options.disabledBuiltinTools),
    options.removedBuiltinTools,
  );
  const fleetToolsAllowed = isOwnerStartedRun(options.trigger, Boolean(options.followUpFromUser));
  return selectCloudAgentTools(
    selectMemoryTools(
      filterBuiltinToolsForRun(
        filterBuiltinToolsForThread(
          filterPageBrowserTools(
            filterImageReturningComputerTools(builtinAgentTools, options.graphicalToolsAllowed),
            options.pageBrowserAllowed ?? options.graphicalToolsAllowed,
          ),
          options.groupId,
        ),
        options.trigger,
      ),
      options.semanticMemoryEnabled,
      Boolean(options.semanticMemoryForgets),
    ),
    Boolean(options.cloudAgentEnabled),
  ).filter(
    (tool) =>
      (!options.guestRun || GUEST_TOOL_NAMES.has(tool.name)) &&
      !disabled.has(tool.name) &&
      (options.trigger !== "created" || CREATED_RUN_TOOL_NAMES.has(tool.name)) &&
      (!FLEET_TOOL_NAMES_SET.has(tool.name) ||
        (Boolean(options.fleetManagement) && fleetToolsAllowed)) &&
      (options.paymentWalletEnabled || !PURCHASE_TOOL_NAMES.has(tool.name)) &&
      (options.mediaImagesEnabled || tool.name !== "generate_image") &&
      (options.mediaVideoEnabled || tool.name !== "generate_video") &&
      (options.trigger === "routine" || tool.name !== "routine_report_failure") &&
      (options.ticketBoardEnabled ||
        (tool.name !== "board_tickets" && !tool.name.startsWith("ticket_"))) &&
      (options.assistantExtendedToolsEnabled || !EXTENDED_ASSISTANT_TOOL_NAMES.has(tool.name)) &&
      (options.dataToolsEnabled || !DATA_TOOL_NAMES_SET.has(tool.name)) &&
      (options.publishedAppsEnabled || !PUBLISHED_PAGE_TOOL_NAMES_SET.has(tool.name)) &&
      (options.marketingPostsEnabled || !tool.name.startsWith("content_")) &&
      (options.workflowsEnabled || !WORKFLOW_TOOL_NAMES_SET.has(tool.name)) &&
      (options.marketingAdsDashboardEnabled || !tool.name.startsWith("ads_")) &&
      (options.instagramEngagementEnabled || tool.name !== "instagram_engagement_run") &&
      ((options.agendaEnabled ?? AGENDA_FEATURE_ENABLED) || !BOOKING_TOOL_NAMES.has(tool.name)) &&
      (!isBackgroundRunTrigger(options.trigger) ||
        ![
          "message_user",
          "react_to_message",
          "message_bot",
          "handoff_to_bot",
          "message_agent",
          "generate_image",
          "generate_video",
        ].includes(tool.name)) &&
      (options.voiceCall || tool.name !== "end_call") &&
      (options.trigger === "routine" || tool.name !== "routine_no_update") &&
      (options.userComputer || tool.name !== "user_computer_shell") &&
      // Already on a call, or reached through a messaging channel that cannot ring.
      ((options.phoneCallsEnabled &&
        !options.groupId &&
        !options.voiceCall &&
        !options.messagingChannelRun &&
        !isBackgroundRunTrigger(options.trigger)) ||
        tool.name !== "call_user") &&
      (options.historyRetrievalEnabled ||
        !["search_history", "read_history"].includes(tool.name)) &&
      (!options.messagingChannelRun ||
        (![
          "remember",
          "save_shared_memory",
          "save_memory",
          "recall_memory",
          "forget_memory",
          "board_tickets",
        ].includes(tool.name) &&
          !tool.name.startsWith("ticket_") &&
          (Boolean(options.messagingSenderIsOwner) ||
            (tool.name !== "task_catalog" &&
              !tool.name.startsWith("scratchpad_") &&
              !tool.name.startsWith("content_") &&
              !tool.name.startsWith("ads_") &&
              tool.name !== "instagram_engagement_run")))),
  );
}

export const PAGE_BROWSER_TOOL_NAMES = new Set([
  "browser_navigate",
  "browser_snapshot",
  "browser_act",
]);

export function filterPageBrowserTools<T extends { name: string }>(
  tools: T[],
  pageBrowserAllowed: boolean,
): T[] {
  if (pageBrowserAllowed) return tools;
  return tools.filter((tool) => !PAGE_BROWSER_TOOL_NAMES.has(tool.name));
}

/** The fleet tools this run was offered, the same decision as tool selection. */
export function offeredFleetTools(tools: readonly { name: string }[]): string[] {
  return tools.map((tool) => tool.name).filter((name) => FLEET_TOOL_NAMES_SET.has(name));
}

/** How much a tool list weighs in a model request: names, descriptions and argument schemas. */
export function toolSchemaChars(
  tools: readonly { name: string; description?: string; inputSchema?: unknown }[],
): number {
  return tools.reduce(
    (total, tool) =>
      total +
      tool.name.length +
      (tool.description?.length ?? 0) +
      JSON.stringify(tool.inputSchema ?? {}).length,
    0,
  );
}
