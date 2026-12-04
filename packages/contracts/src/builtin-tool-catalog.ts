import { BUILTIN_TOOL_NAMES, type BuiltinToolName } from "./builtin-tools.js";
import { AGENDA_FEATURE_ENABLED } from "./features.js";

/**
 * What the product does with each built-in tool, apart from what the tool does. The screen that lists a bot's tools
 * groups them by `category`; `placement` says whether a bot gets the tool and how it can be changed:
 * - `on`: offered to a new bot; a person can switch it off.
 * - `hidden`: the bot's own plumbing (memory, files, to-dos, asking questions). Always offered, never listed.
 * - `removed`: never offered to any bot, whatever its settings say. The code stays for what already depends on it.
 * Every name in BUILTIN_TOOL_NAMES needs an entry here: the type below fails the build for one that is missing.
 */
export const BUILTIN_TOOL_CATEGORIES = [
  "prospecting",
  "accounts",
  "enrichment",
  "outreach",
  "research",
  "interaction",
  "files",
  "connectors",
  "secrets",
  "computer",
  "memory",
  "routines",
  "skills",
  "payments",
  "cloud_agents",
  "team",
  "external_agents",
] as const;
export type BuiltinToolCategory = (typeof BUILTIN_TOOL_CATEGORIES)[number];

export type BuiltinToolPlacement = "on" | "hidden" | "removed";

export const BUILTIN_TOOL_CATALOG = {
  // prospecting
  descoberta_search: { category: "prospecting", placement: "on" },
  descoberta_estimate: { category: "prospecting", placement: "on" },
  descoberta_add_to_accounts: { category: "prospecting", placement: "on" },
  discovery_search: { category: "prospecting", placement: "on" },
  discovery_round_create: { category: "prospecting", placement: "on" },
  discovery_round_list: { category: "prospecting", placement: "on" },
  discovery_round_run: { category: "prospecting", placement: "on" },
  discovery_propose: { category: "prospecting", placement: "on" },
  signal_list: { category: "prospecting", placement: "on" },
  signal_collect: { category: "prospecting", placement: "on" },
  signal_run_batch: { category: "prospecting", placement: "on" },
  signal_add: { category: "prospecting", placement: "on" },
  always_on_status: { category: "prospecting", placement: "on" },
  always_on_configure: { category: "prospecting", placement: "on" },
  // accounts
  account_list: { category: "accounts", placement: "on" },
  account_get: { category: "accounts", placement: "on" },
  account_create: { category: "accounts", placement: "on" },
  accounts_export: { category: "accounts", placement: "on" },
  accounts_import: { category: "accounts", placement: "on" },
  account_next_step: { category: "accounts", placement: "on" },
  account_update: { category: "accounts", placement: "on" },
  credits_balance: { category: "accounts", placement: "on" },
  contact_list: { category: "accounts", placement: "on" },
  contact_add: { category: "accounts", placement: "on" },
  interaction_list: { category: "accounts", placement: "on" },
  interaction_add: { category: "accounts", placement: "on" },
  account_mark_in_crm: { category: "accounts", placement: "on" },
  booking_calendar_list: {
    category: "accounts",
    placement: AGENDA_FEATURE_ENABLED ? "on" : "removed",
  },
  booking_calendar_create: {
    category: "accounts",
    placement: AGENDA_FEATURE_ENABLED ? "on" : "removed",
  },
  // enrichment
  enrich: { category: "enrichment", placement: "on" },
  committee_find: { category: "enrichment", placement: "on" },
  committee_partners: { category: "enrichment", placement: "on" },
  company_phones: { category: "enrichment", placement: "removed" },
  // outreach
  sequence_list: { category: "outreach", placement: "on" },
  sequence_propose: { category: "outreach", placement: "on" },
  message_send: { category: "outreach", placement: "on" },
  content_calendar_list: { category: "outreach", placement: "on" },
  content_post_propose: { category: "outreach", placement: "on" },
  content_post_update: { category: "outreach", placement: "on" },
  ads_overview: { category: "outreach", placement: "on" },
  ads_sync_now: { category: "outreach", placement: "on" },
  instagram_engagement_run: { category: "outreach", placement: "on" },
  probe_candidates: { category: "outreach", placement: "on" },
  probe_propose: { category: "outreach", placement: "on" },
  probe_pending: { category: "outreach", placement: "on" },
  probe_score: { category: "outreach", placement: "on" },
  // research
  web_search: { category: "research", placement: "on" },
  web_fetch: { category: "research", placement: "on" },
  // interaction
  ask_user: { category: "interaction", placement: "hidden" },
  propose_plan: { category: "interaction", placement: "hidden" },
  ask_confirm: { category: "interaction", placement: "hidden" },
  ask_form: { category: "interaction", placement: "hidden" },
  open_app_view: { category: "interaction", placement: "hidden" },
  message_user: { category: "interaction", placement: "hidden" },
  react_to_message: { category: "interaction", placement: "hidden" },
  request_takeover: { category: "interaction", placement: "hidden" },
  call_user: { category: "interaction", placement: "on" },
  end_call: { category: "interaction", placement: "hidden" },
  // files
  attach_file: { category: "files", placement: "on" },
  render_plot: { category: "files", placement: "on" },
  create_spreadsheet: { category: "files", placement: "on" },
  render_slides: { category: "files", placement: "on" },
  data_load: { category: "files", placement: "on" },
  data_describe: { category: "files", placement: "on" },
  data_sql: { category: "files", placement: "on" },
  data_show: { category: "files", placement: "on" },
  data_export: { category: "files", placement: "on" },
  publish_page: { category: "files", placement: "on" },
  unpublish_page: { category: "files", placement: "on" },
  list_files: { category: "files", placement: "hidden" },
  read_file: { category: "files", placement: "hidden" },
  write_file: { category: "files", placement: "hidden" },
  generate_image: { category: "files", placement: "on" },
  generate_video: { category: "files", placement: "removed" },
  // connectors
  connect_app: { category: "connectors", placement: "on" },
  add_mcp_server: { category: "connectors", placement: "removed" },
  // secrets
  request_secret: { category: "secrets", placement: "on" },
  list_secrets: { category: "secrets", placement: "on" },
  forget_secret: { category: "secrets", placement: "on" },
  generate_secret: { category: "secrets", placement: "removed" },
  secret_request: { category: "secrets", placement: "removed" },
  // computer
  browser_navigate: { category: "computer", placement: "on" },
  browser_snapshot: { category: "computer", placement: "on" },
  browser_act: { category: "computer", placement: "on" },
  computer_observe: { category: "computer", placement: "on" },
  computer_act: { category: "computer", placement: "on" },
  computer_tool_status: { category: "computer", placement: "on" },
  computer_install_tool: { category: "computer", placement: "on" },
  shell: { category: "computer", placement: "removed" },
  user_computer_shell: { category: "computer", placement: "removed" },
  open_path: { category: "computer", placement: "removed" },
  launch_app: { category: "computer", placement: "removed" },
  // memory
  remember: { category: "memory", placement: "on" },
  propose_knowledge_update: { category: "memory", placement: "on" },
  save_shared_memory: { category: "memory", placement: "on" },
  update_icp: { category: "memory", placement: "on" },
  search_memory: { category: "memory", placement: "hidden" },
  save_memory: { category: "memory", placement: "hidden" },
  recall_memory: { category: "memory", placement: "hidden" },
  memory_fact_save: { category: "memory", placement: "hidden" },
  memory_fact_search: { category: "memory", placement: "hidden" },
  search_log_read: { category: "research", placement: "on" },
  forget_memory: { category: "memory", placement: "hidden" },
  company_profile_set: { category: "memory", placement: "hidden" },
  onboarding_step: { category: "memory", placement: "hidden" },
  plan_set: { category: "memory", placement: "hidden" },
  routine_no_update: { category: "routines", placement: "hidden" },
  search_history: { category: "memory", placement: "hidden" },
  read_history: { category: "memory", placement: "hidden" },
  // routines
  schedule_create: { category: "routines", placement: "on" },
  schedule_list: { category: "routines", placement: "on" },
  schedule_update: { category: "routines", placement: "on" },
  schedule_cancel: { category: "routines", placement: "on" },
  routine_report_failure: { category: "routines", placement: "hidden" },
  task_catalog: { category: "routines", placement: "hidden" },
  scratchpad_list: { category: "routines", placement: "hidden" },
  scratchpad_add: { category: "routines", placement: "hidden" },
  scratchpad_update: { category: "routines", placement: "hidden" },
  scratchpad_complete: { category: "routines", placement: "hidden" },
  scratchpad_remove: { category: "routines", placement: "hidden" },
  board_tickets: { category: "routines", placement: "removed" },
  ticket_get: { category: "routines", placement: "removed" },
  ticket_create: { category: "routines", placement: "removed" },
  ticket_update: { category: "routines", placement: "removed" },
  ticket_comment: { category: "routines", placement: "removed" },
  // skills
  skill_read: { category: "skills", placement: "hidden" },
  skill_create: { category: "skills", placement: "on" },
  skill_update: { category: "skills", placement: "on" },
  skill_delete: { category: "skills", placement: "on" },
  // payments
  request_purchase: { category: "payments", placement: "removed" },
  purchase_status: { category: "payments", placement: "removed" },
  paid_request: { category: "payments", placement: "removed" },
  // cloud_agents
  cloud_agent_launch: { category: "cloud_agents", placement: "removed" },
  cloud_agent_status: { category: "cloud_agents", placement: "removed" },
  cloud_agent_reply: { category: "cloud_agents", placement: "removed" },
  cloud_agent_cancel: { category: "cloud_agents", placement: "removed" },
  // team
  update_bot: { category: "team", placement: "hidden" },
  run_subagent: { category: "team", placement: "hidden" },
  propose_instructions_update: { category: "team", placement: "on" },
  spawn_bot: { category: "team", placement: "on" },
  archive_bot: { category: "team", placement: "on" },
  message_bot: { category: "team", placement: "on" },
  handoff_to_bot: { category: "team", placement: "on" },
  list_fleet: { category: "team", placement: "on" },
  create_group: { category: "team", placement: "on" },
  update_group: { category: "team", placement: "on" },
  organize_bot: { category: "team", placement: "on" },
  set_child_instructions: { category: "team", placement: "on" },
  set_child_bot_model: { category: "team", placement: "on" },
  create_child_routine: { category: "team", placement: "on" },
  create_space: { category: "team", placement: "removed" },
  // external_agents
  connect_agent: { category: "external_agents", placement: "removed" },
  respond_agent_connection: { category: "external_agents", placement: "removed" },
  message_agent: { category: "external_agents", placement: "removed" },
} as const satisfies Record<
  BuiltinToolName,
  { category: BuiltinToolCategory; placement: BuiltinToolPlacement }
>;

const namesPlaced = (placement: BuiltinToolPlacement): BuiltinToolName[] =>
  BUILTIN_TOOL_NAMES.filter((name) => BUILTIN_TOOL_CATALOG[name].placement === placement);

/** Switched off when a bot is created: none, a new bot starts with every tool and a person switches off what they do not want. */
export const DEFAULT_DISABLED_BUILTIN_TOOLS: readonly BuiltinToolName[] = [];
/** Never offered to any bot. */
export const REMOVED_BUILTIN_TOOLS: ReadonlySet<string> = new Set(namesPlaced("removed"));
/** Always offered, and not listed for a person to switch. */
export const HIDDEN_BUILTIN_TOOLS: ReadonlySet<string> = new Set(namesPlaced("hidden"));

/**
 * The tools left out of a turn: what the bot switched off, plus what is removed, and never a hidden one, because the bot
 * stops working without them. This is the one place that decides it.
 */
export function effectiveDisabledBuiltinTools(
  disabled: ReadonlySet<string>,
  removed: ReadonlySet<string> = REMOVED_BUILTIN_TOOLS,
): Set<string> {
  const result = new Set<string>(removed);
  for (const name of disabled) if (!HIDDEN_BUILTIN_TOOLS.has(name)) result.add(name);
  return result;
}

/** The tools a person can switch on and off, grouped for the screen that lists them: no hidden or removed ones. */
export function listedBuiltinToolsByCategory(leaveOut: readonly string[] = []): Array<{
  category: BuiltinToolCategory;
  tools: BuiltinToolName[];
}> {
  return BUILTIN_TOOL_CATEGORIES.map((category) => ({
    category,
    tools: BUILTIN_TOOL_NAMES.filter((name) => {
      const entry = BUILTIN_TOOL_CATALOG[name];
      return entry.category === category && entry.placement === "on" && !leaveOut.includes(name);
    }),
  })).filter((group) => group.tools.length > 0);
}
