import * as z from "zod";

/** Fleet management tools. Only list_fleet is read-only. */
export const FLEET_TOOL_NAMES = [
  "list_fleet",
  "create_group",
  "update_group",
  "organize_bot",
  "set_child_instructions",
  "set_child_bot_model",
  "create_child_routine",
] as const;

export const FLEET_WRITE_TOOL_NAMES = FLEET_TOOL_NAMES.filter(
  (name): name is Exclude<(typeof FLEET_TOOL_NAMES)[number], "list_fleet"> => name !== "list_fleet",
);

/** Built-in tool names a bot may disable. Kept aligned with the adapter tool list. */
export const BUILTIN_TOOL_NAMES = [
  "computer_observe",
  "computer_act",
  "browser_navigate",
  "browser_snapshot",
  "browser_act",
  "list_files",
  "read_file",
  "write_file",
  "attach_file",
  "shell",
  "user_computer_shell",
  "open_path",
  "launch_app",
  "computer_tool_status",
  "computer_install_tool",
  "request_takeover",
  "ask_user",
  "propose_plan",
  "ask_confirm",
  "ask_form",
  "connect_app",
  "message_user",
  "react_to_message",
  "request_secret",
  "generate_secret",
  "list_secrets",
  "secret_request",
  "forget_secret",
  "render_plot",
  "create_spreadsheet",
  "render_slides",
  "data_load",
  "data_describe",
  "data_sql",
  "data_show",
  "data_export",
  "publish_page",
  "unpublish_page",
  "generate_image",
  "generate_video",
  "add_mcp_server",
  "remember",
  "save_shared_memory",
  "update_icp",
  "web_search",
  "web_fetch",
  "enrich",
  "cloud_agent_launch",
  "cloud_agent_status",
  "cloud_agent_reply",
  "cloud_agent_cancel",
  "request_purchase",
  "purchase_status",
  "paid_request",
  "search_history",
  "read_history",
  "save_memory",
  "recall_memory",
  "search_memory",
  "forget_memory",
  "memory_fact_save",
  "memory_fact_search",
  "search_log_read",
  "task_catalog",
  "scratchpad_list",
  "scratchpad_add",
  "scratchpad_update",
  "scratchpad_complete",
  "scratchpad_remove",
  "board_tickets",
  "ticket_get",
  "ticket_create",
  "ticket_update",
  "ticket_comment",
  "account_list",
  "account_get",
  "account_create",
  "accounts_export",
  "accounts_import",
  "account_next_step",
  "credits_balance",
  "descoberta_search",
  "descoberta_estimate",
  "descoberta_add_to_accounts",
  "open_app_view",
  "discovery_propose",
  "discovery_round_create",
  "discovery_round_list",
  "discovery_round_run",
  "discovery_search",
  "account_update",
  "contact_list",
  "contact_add",
  "committee_find",
  "committee_partners",
  "company_phones",
  "company_profile_set",
  "onboarding_step",
  "plan_set",
  "routine_no_update",
  "signal_list",
  "signal_add",
  "signal_collect",
  "signal_run_batch",
  "always_on_status",
  "always_on_configure",
  "probe_candidates",
  "probe_propose",
  "probe_pending",
  "probe_score",
  "interaction_add",
  "account_mark_in_crm",
  "booking_calendar_list",
  "booking_calendar_create",
  "sequence_propose",
  "message_send",
  "sequence_list",
  "content_calendar_list",
  "content_post_propose",
  "content_post_update",
  "ads_overview",
  "ads_sync_now",
  "instagram_engagement_run",
  "interaction_list",
  "schedule_create",
  "schedule_list",
  "schedule_update",
  "schedule_cancel",
  "routine_report_failure",
  "end_call",
  "call_user",
  "skill_read",
  "skill_create",
  "skill_update",
  "skill_delete",
  "run_subagent",
  "propose_instructions_update",
  "propose_knowledge_update",
  "create_space",
  "spawn_bot",
  "update_bot",
  ...FLEET_TOOL_NAMES,
  "archive_bot",
  "message_bot",
  "handoff_to_bot",
  "connect_agent",
  "respond_agent_connection",
  "message_agent",
] as const;

export const BuiltinToolNameSchema = z.enum(BUILTIN_TOOL_NAMES);
export type BuiltinToolName = z.infer<typeof BuiltinToolNameSchema>;

const builtinToolNameSet: ReadonlySet<string> = new Set(BUILTIN_TOOL_NAMES);

export function isBuiltinToolName(name: string): name is BuiltinToolName {
  return builtinToolNameSet.has(name);
}

export function disabledBuiltinToolSet(names: readonly string[] | undefined): Set<string> {
  const disabled = new Set<string>();
  if (!names) return disabled;
  for (const raw of names) {
    const name = raw.trim();
    if (isBuiltinToolName(name)) disabled.add(name);
  }
  return disabled;
}

export const DisabledBuiltinToolsSchema = z
  .array(z.string().trim().min(1).max(64))
  .max(BUILTIN_TOOL_NAMES.length)
  .superRefine((names, ctx) => {
    names.forEach((name, index) => {
      if (!isBuiltinToolName(name)) {
        ctx.addIssue({
          code: "custom",
          message: `Unknown built-in tool: ${name}`,
          path: [index],
        });
      }
    });
  })
  .transform((names) => [...new Set(names)]);
