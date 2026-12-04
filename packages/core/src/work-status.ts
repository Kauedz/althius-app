import type { BuiltinToolName } from "@althius/contracts";

/**
 * What a bot is doing right now, in the person's terms. This is the one place that turns a tool or a
 * step into a status: the chat, the mobile app and the messaging channels all read it. A status says
 * what is happening, never how or with whom, so no tool, provider or model name belongs here.
 */
export type WorkStatus =
  | "thinking"
  | "writing"
  | "discovery"
  | "company"
  | "committee"
  | "contacts"
  | "jobs"
  | "signals"
  | "accounts"
  | "sequence"
  | "message"
  | "research"
  | "ads"
  | "reviews"
  | "memory"
  | "chart"
  | "files"
  | "working";

/**
 * The English source line of each status. The interfaces translate by status, not by this text; the
 * line is what travels in a progress event, and reading it back gives the same status.
 */
export const WORK_STATUS_LINE: Record<WorkStatus, string> = {
  thinking: "Thinking…",
  writing: "Writing the reply…",
  discovery: "Finding companies…",
  company: "Looking up company data…",
  committee: "Building the buying committee…",
  contacts: "Enriching contacts…",
  jobs: "Analyzing job posts…",
  signals: "Collecting signals…",
  accounts: "Organizing accounts and contacts…",
  sequence: "Preparing the sequence…",
  message: "Preparing the message…",
  research: "Researching…",
  ads: "Checking ads…",
  reviews: "Reading reviews…",
  memory: "Recalling the conversation…",
  chart: "Building the chart…",
  files: "Organizing the data…",
  working: "Working…",
};

export const WORK_STATUSES = Object.keys(WORK_STATUS_LINE) as WorkStatus[];

/** Every built-in tool has a status. A new tool does not compile until it is given one. */
export const BUILTIN_TOOL_WORK_STATUS: Record<BuiltinToolName, WorkStatus> = {
  computer_observe: "working",
  computer_act: "working",
  browser_navigate: "research",
  browser_snapshot: "research",
  browser_act: "working",
  list_files: "files",
  read_file: "files",
  write_file: "files",
  attach_file: "files",
  shell: "files",
  user_computer_shell: "files",
  open_path: "files",
  launch_app: "working",
  computer_tool_status: "working",
  computer_install_tool: "working",
  request_takeover: "working",
  ask_user: "working",
  propose_plan: "working",
  ask_confirm: "working",
  ask_form: "working",
  connect_app: "working",
  message_user: "writing",
  react_to_message: "writing",
  request_secret: "working",
  generate_secret: "working",
  list_secrets: "working",
  secret_request: "working",
  forget_secret: "working",
  render_plot: "chart",
  create_spreadsheet: "files",
  render_slides: "files",
  data_load: "files",
  data_describe: "files",
  data_sql: "files",
  data_show: "chart",
  data_export: "files",
  publish_page: "working",
  unpublish_page: "working",
  generate_image: "working",
  generate_video: "working",
  add_mcp_server: "working",
  remember: "memory",
  save_shared_memory: "memory",
  update_icp: "memory",
  web_search: "research",
  web_fetch: "research",
  enrich: "contacts",
  cloud_agent_launch: "working",
  cloud_agent_status: "working",
  cloud_agent_reply: "working",
  cloud_agent_cancel: "working",
  request_purchase: "working",
  purchase_status: "working",
  paid_request: "working",
  search_history: "memory",
  read_history: "memory",
  save_memory: "memory",
  recall_memory: "memory",
  search_memory: "memory",
  forget_memory: "memory",
  memory_fact_save: "memory",
  memory_fact_search: "memory",
  search_log_read: "research",
  task_catalog: "working",
  scratchpad_list: "working",
  scratchpad_add: "working",
  scratchpad_update: "working",
  scratchpad_complete: "working",
  scratchpad_remove: "working",
  board_tickets: "working",
  ticket_get: "working",
  ticket_create: "working",
  ticket_update: "working",
  ticket_comment: "working",
  account_list: "accounts",
  account_get: "accounts",
  account_create: "accounts",
  accounts_export: "accounts",
  accounts_import: "accounts",
  account_next_step: "accounts",
  credits_balance: "working",
  descoberta_search: "discovery",
  descoberta_estimate: "discovery",
  descoberta_add_to_accounts: "accounts",
  open_app_view: "working",
  discovery_propose: "discovery",
  discovery_round_create: "discovery",
  discovery_round_list: "discovery",
  discovery_round_run: "discovery",
  discovery_search: "discovery",
  account_update: "accounts",
  contact_list: "accounts",
  contact_add: "accounts",
  committee_find: "committee",
  committee_partners: "committee",
  company_phones: "committee",
  company_profile_set: "company",
  onboarding_step: "company",
  plan_set: "working",
  routine_no_update: "working",
  signal_list: "signals",
  signal_add: "signals",
  signal_collect: "signals",
  signal_run_batch: "signals",
  always_on_status: "signals",
  always_on_configure: "working",
  probe_candidates: "working",
  probe_propose: "working",
  probe_pending: "working",
  probe_score: "working",
  interaction_add: "accounts",
  account_mark_in_crm: "accounts",
  sequence_propose: "sequence",
  message_send: "message",
  sequence_list: "sequence",
  content_calendar_list: "working",
  content_post_propose: "working",
  content_post_update: "working",
  ads_overview: "ads",
  ads_sync_now: "ads",
  instagram_engagement_run: "signals",
  interaction_list: "accounts",
  booking_calendar_list: "accounts",
  booking_calendar_create: "accounts",
  schedule_create: "working",
  schedule_list: "working",
  schedule_update: "working",
  schedule_cancel: "working",
  routine_report_failure: "working",
  end_call: "working",
  call_user: "working",
  skill_read: "working",
  skill_create: "working",
  skill_update: "working",
  skill_delete: "working",
  run_subagent: "working",
  propose_instructions_update: "working",
  propose_knowledge_update: "working",
  create_space: "working",
  spawn_bot: "working",
  update_bot: "working",
  list_fleet: "working",
  create_group: "working",
  update_group: "working",
  organize_bot: "working",
  set_child_instructions: "working",
  set_child_bot_model: "working",
  create_child_routine: "working",
  archive_bot: "working",
  message_bot: "working",
  handoff_to_bot: "working",
  connect_agent: "working",
  respond_agent_connection: "working",
  message_agent: "working",
};

/**
 * Tools the app does not own (connected apps, MCP servers) are read by the words in their name. Ordered:
 * the first rule whose stem starts one of the words wins. A name that matches nothing is plain "working".
 */
const NAME_RULES: readonly (readonly [WorkStatus, readonly string[]])[] = [
  ["message", ["send", "whatsapp", "message", "reply", "draft", "probe", "dm"]],
  ["jobs", ["job", "vaga", "gupy", "hiring", "indeed", "career", "recruit"]],
  ["ads", ["ad", "ads", "anuncio", "advert", "campaign"]],
  ["reviews", ["review", "reclame", "avalia", "rating", "complaint"]],
  ["committee", ["committee", "comite"]],
  [
    "contacts",
    ["enrich", "contact", "email", "phone", "lusha", "apollo", "people", "person", "lead"],
  ],
  ["signals", ["signal", "sinal"]],
  ["memory", ["memory", "history", "recall", "remember"]],
  ["chart", ["plot", "chart", "graph"]],
  ["files", ["file", "shell", "sheet", "csv", "spreadsheet", "write", "read", "attach"]],
  ["discovery", ["discovery", "prospect"]],
  ["company", ["company", "domain", "cnpj"]],
  [
    "research",
    [
      "search",
      "fetch",
      "browse",
      "web",
      "page",
      "composio",
      "treg",
      "apify",
      "scrape",
      "scrap",
      "crawl",
      "research",
      "lookup",
    ],
  ],
];

const SHORT_EXACT = new Set(["ad", "ads", "dm"]);

function wordsOf(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const STATUS_BY_LINE = new Map<string, WorkStatus>(
  WORK_STATUSES.map((status) => [WORK_STATUS_LINE[status], status]),
);

const BUILTIN_STATUS = new Map<string, WorkStatus>(Object.entries(BUILTIN_TOOL_WORK_STATUS));

/**
 * The status behind a tool name ("discovery_search"), its humanized step label ("Discovery search") or
 * a status line ("Finding companies…").
 */
export function workStatusOf(nameOrLabel: string): WorkStatus {
  const line = STATUS_BY_LINE.get(nameOrLabel.trim());
  if (line) return line;
  const words = wordsOf(nameOrLabel);
  const builtin = BUILTIN_STATUS.get(words.join("_"));
  if (builtin) return builtin;
  for (const [status, stems] of NAME_RULES) {
    const hit = words.some((word) =>
      stems.some((stem) => (SHORT_EXACT.has(stem) ? word === stem : word.startsWith(stem))),
    );
    if (hit) return status;
  }
  return "working";
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.toLowerCase() : "";
}

/**
 * The status of one tool call. The arguments only refine tools that do more than one kind of work:
 * an enrichment of a company is not one of a person, and collecting job posts is looking for openings.
 */
export function workStatusForToolCall(toolName: string, args?: unknown): WorkStatus {
  const status = workStatusOf(toolName);
  const record = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
  if (toolName === "enrich") return textOf(record.kind) === "company" ? "company" : "contacts";
  if (toolName === "signal_collect" || toolName === "discovery_search") {
    const wanted = [record.typeId, record.signal, record.topic].map(textOf).join(" ");
    const roles = record.roles;
    if (/job|vaga|hiring/.test(wanted) || (Array.isArray(roles) && roles.length > 0)) return "jobs";
  }
  return status;
}

/** The line a progress event carries for one tool call. */
export function workStatusLineForToolCall(toolName: string, args?: unknown): string {
  return WORK_STATUS_LINE[workStatusForToolCall(toolName, args)];
}

/**
 * Words a status never contains: providers, internal tools, models and how the work is done. Checked
 * by tests over every status line in every shipped language.
 */
export const WORK_STATUS_FORBIDDEN =
  /composio|\btreg\b|apify|duck\s?duck\s?go|brave|bigdata|apollo|lusha|hunter|\bclay\b|openai|\bgpt|claude|gemini|llama|internet|\bweb\b|actor|scraper|crawler|provider|webhook|https?:|www\.|[a-z]+_[a-z]+/i;
