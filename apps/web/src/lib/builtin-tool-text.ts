import type { BuiltinToolCategory, BuiltinToolName } from "@althius/contracts";
import { isBuiltinToolName } from "@althius/contracts";
import { humanizeToolName } from "@althius/core";
import { t } from "@lingui/core/macro";
import { AGENDA_ENABLED } from "./features";

/**
 * What a person reads about each of the bot's built-in tools: a name and, for the ones they can switch, one line on what
 * it does. The catalog in contracts says which tools exist and where they belong; the words live here, in the language
 * of the screen. A tool without an entry fails the type check.
 */
type ToolText = { name: string; about?: string };

const TOOL_TEXT: Record<BuiltinToolName, () => ToolText> = {
  discovery_search: () => ({
    name: t`Find companies`,
    about: t`Finds the exact number of companies you ask for, by segment, city, size, activity or signals, and checks them against public records.`,
  }),
  discovery_round_create: () => ({
    name: t`Save a search`,
    about: t`Saves a company search to review and run later. Nothing is charged until it runs.`,
  }),
  discovery_round_list: () => ({
    name: t`See saved searches`,
    about: t`Lists the saved searches, what each one looks for and how many companies it brings.`,
  }),
  discovery_round_run: () => ({
    name: t`Run a saved search`,
    about: t`Runs a saved search now, by name. The companies show up in Discovery and in the chat.`,
  }),
  discovery_propose: () => ({
    name: t`Suggest a company`,
    about: t`Puts a company it found in the Discovery queue for someone to approve, discard or exclude.`,
  }),
  descoberta_search: () => ({
    name: t`Search public company base`,
    about: t`Counts and previews companies in the public CNPJ base by CNAE, state, city, size, capital and status at zero credit cost.`,
  }),
  descoberta_estimate: () => ({
    name: t`Estimate import credits`,
    about: t`Checks how many credits importing companies from the public base will cost and compares against available balance.`,
  }),
  descoberta_add_to_accounts: () => ({
    name: t`Add companies from public base`,
    about: t`Imports companies from the public CNPJ base into Accounts using workspace credits, always after your confirmation.`,
  }),
  credits_balance: () => ({
    name: t`Check credit balance`,
    about: t`Reads the workspace credit balance and member allowance.`,
  }),
  open_app_view: () => ({ name: t`Open app screen` }),
  signal_list: () => ({
    name: t`See recorded signals`,
    about: t`Lists buying signals already saved on an account or across the workspace.`,
  }),
  signal_collect: () => ({
    name: t`Check buying signals`,
    about: t`Looks in an account for signals such as news, job posts, posts, ads and reviews.`,
  }),
  signal_run_batch: () => ({
    name: t`Run signal batch`,
    about: t`Checks multiple buying signals in parallel for one account for a single credit and returns a per-signal audit report.`,
  }),
  always_on_status: () => ({
    name: t`Check Always-On radar`,
    about: t`Shows the Standing Brief interruption rules, autonomous credit limit, and active pipeline exceptions at zero cost.`,
  }),
  always_on_configure: () => ({
    name: t`Configure Always-On brief`,
    about: t`Updates the Standing Brief quiet hours, daily interruption budget, monitored free signals, and autonomous credit ceiling after your approval.`,
  }),
  signal_add: () => ({
    name: t`Record a signal`,
    about: t`Notes a buying signal on an account, with its source. A signal under 30 days old makes the account hot.`,
  }),
  account_list: () => ({
    name: t`See accounts`,
    about: t`Lists the accounts of the space with their stage, signals and committee.`,
  }),
  account_get: () => ({
    name: t`Inspect an account`,
    about: t`Reads an account's full dossier: registry details, contacts, signals, interactions and sequences.`,
  }),
  account_create: () => ({
    name: t`Add an account`,
    about: t`Adds a company to the accounts. If it is already there, it fills the empty fields without duplicating it.`,
  }),
  accounts_export: () => ({
    name: t`Export accounts`,
    about: t`Exports the space's accounts and contacts to CSV or XLSX and attaches the file to the chat.`,
  }),
  accounts_import: () => ({
    name: t`Import accounts`,
    about: t`Previews or imports accounts and contacts from CSV or XLSX into the space.`,
  }),
  account_next_step: () => ({
    name: t`Set next step`,
    about: t`Schedules or clears the next follow-up date and note for an account.`,
  }),
  account_update: () => ({
    name: t`Update an account`,
    about: t`Changes the name, site, tax ID, size, city, state, segment, fit or stage of an account.`,
  }),
  contact_list: () => ({
    name: t`See contacts`,
    about: t`Lists the people of an account with their role, email, phone and LinkedIn.`,
  }),
  contact_add: () => ({
    name: t`Add a contact`,
    about: t`Adds a person to the buying committee of an account.`,
  }),
  interaction_list: () => ({
    name: t`See contact history`,
    about: t`Lists calls, meetings and messages with the account, newest first.`,
  }),
  interaction_add: () => ({
    name: t`Record a contact`,
    about: t`Records an email, message, call, meeting or note with the account.`,
  }),
  account_mark_in_crm: () => ({
    name: t`Mark as sent to the CRM`,
    about: t`Moves the account to In CRM once it and its contacts are already in your CRM.`,
  }),
  booking_calendar_list: () =>
    AGENDA_ENABLED
      ? {
          name: t`See booking calendars`,
          about: t`Lists the workspace's meeting booking links and upcoming open slots to share with you in chat.`,
        }
      : { name: humanizeToolName("booking_calendar_list") },
  booking_calendar_create: () =>
    AGENDA_ENABLED
      ? {
          name: t`Create a booking calendar`,
          about: t`Creates a shareable meeting booking link for the workspace.`,
        }
      : { name: humanizeToolName("booking_calendar_create") },
  enrich: () => ({
    name: t`Complete details`,
    about: t`Looks up a person, a company or a work email: role, company, size, sector and location.`,
  }),
  committee_find: () => ({
    name: t`Find decision makers`,
    about: t`Finds the people of an account's buying committee by role, with name, role, email, phone and LinkedIn.`,
  }),
  committee_partners: () => ({
    name: t`Find company partners`,
    about: t`Finds the partners of a company in the public registry, to add them to the committee.`,
  }),
  company_phones: () => ({
    name: t`Find company phones`,
    about: t`Looks up the company's own phones, and which take WhatsApp, only when you ask.`,
  }),
  sequence_list: () => ({
    name: t`See sequences`,
    about: t`Lists the outreach sequences of an account, with their steps and status.`,
  }),
  sequence_propose: () => ({
    name: t`Suggest a sequence`,
    about: t`Builds an outreach sequence (email, WhatsApp, LinkedIn) that only starts after you approve it.`,
  }),
  message_send: () => ({
    name: t`Send a message`,
    about: t`Sends a one-off WhatsApp, LinkedIn or email message, or a LinkedIn invitation, always after you approve it.`,
  }),
  content_calendar_list: () => ({
    name: t`Read content calendar`,
    about: t`Lists scheduled, proposed, and published marketing posts with connected channels.`,
  }),
  content_post_propose: () => ({
    name: t`Propose a marketing post`,
    about: t`Saves a draft or proposal for Instagram or LinkedIn in the Marketing calendar; nothing publishes without approval.`,
  }),
  content_post_update: () => ({
    name: t`Update a marketing post`,
    about: t`Edits a post in the Marketing calendar. Editing an approved post resets it to pending approval.`,
  }),
  ads_overview: () => ({
    name: t`Inspect ad campaigns`,
    about: t`Reads synced Meta, Google, and LinkedIn Ads campaign metrics separated by currency (read-only).`,
  }),
  ads_sync_now: () => ({
    name: t`Sync ad campaigns`,
    about: t`Triggers a manual ad metrics refresh for connected ad accounts (limited to once per hour).`,
  }),
  instagram_engagement_run: () => ({
    name: t`Check Instagram engagement`,
    about: t`Finds B2B companies that interacted with your Instagram posts and records company signals (never creates personal-data leads).`,
  }),
  probe_candidates: () => ({
    name: t`Mystery customer: candidates`,
    about: t`Shows the accounts that can get a service test and how much is left of the month's limit.`,
  }),
  probe_propose: () => ({
    name: t`Mystery customer: create a test`,
    about: t`Writes a WhatsApp message as if it came from a real customer. It only goes out after you approve it.`,
  }),
  probe_pending: () => ({
    name: t`Mystery customer: waiting for a grade`,
    about: t`Lists the tests sent more than a day ago that have no grade yet, with the company's replies.`,
  }),
  probe_score: () => ({
    name: t`Mystery customer: grade a test`,
    about: t`Grades the company's service: whether it was a bot, the quality and whether the reply led to a sale.`,
  }),
  web_search: () => ({
    name: t`Search the web`,
    about: t`Searches the internet and brings titles, links and excerpts.`,
  }),
  web_fetch: () => ({ name: t`Read a page`, about: t`Opens a public page and reads its text.` }),
  ask_user: () => ({ name: t`Ask with options` }),
  propose_plan: () => ({ name: t`Propose a plan` }),
  ask_confirm: () => ({ name: t`Ask to confirm` }),
  ask_form: () => ({ name: t`Ask with a form` }),
  message_user: () => ({ name: t`Share progress` }),
  react_to_message: () => ({ name: t`React to your message` }),
  request_takeover: () => ({ name: t`Ask you to take over the screen` }),
  call_user: () => ({ name: t`Call you`, about: t`Rings your devices for a voice call.` }),
  end_call: () => ({ name: t`End the call` }),
  attach_file: () => ({
    name: t`Attach a file`,
    about: t`Sends a file the bot made (spreadsheet, report, image) in the chat.`,
  }),
  render_plot: () => ({
    name: t`Make a chart`,
    about: t`Makes a chart from a table and attaches it to the chat.`,
  }),
  render_slides: () => ({
    name: t`Create slide deck`,
    about: t`Renders social carousel or slide deck JPEG images without starting a computer.`,
  }),
  create_spreadsheet: () => ({
    name: t`Create a spreadsheet`,
    about: t`Creates a formatted Excel (.xlsx) or CSV spreadsheet directly in the chat.`,
  }),
  data_load: () => ({
    name: t`Load data file`,
    about: t`Loads a CSV, TSV, JSON, or Excel table from the assistant workspace for SQL queries.`,
  }),
  data_describe: () => ({
    name: t`Inspect table columns`,
    about: t`Summarizes loaded table columns, null rates, and sample values.`,
  }),
  data_sql: () => ({
    name: t`Query table with SQL`,
    about: t`Runs a read-only SQL query and caps returned rows.`,
  }),
  data_show: () => ({
    name: t`Show table or chart`,
    about: t`Posts a compact table or chart artifact card into the conversation.`,
  }),
  data_export: () => ({
    name: t`Export query result`,
    about: t`Writes query results back to CSV or JSON in the workspace.`,
  }),
  publish_page: () => ({
    name: t`Publish a page`,
    about: t`Publishes an HTML dashboard or static site at an unguessable public link after approval.`,
  }),
  unpublish_page: () => ({
    name: t`Unpublish a page`,
    about: t`Takes a published public page offline immediately.`,
  }),
  list_files: () => ({ name: t`List files` }),
  read_file: () => ({ name: t`Read a file` }),
  write_file: () => ({ name: t`Save a file` }),
  generate_image: () => ({
    name: t`Generate an image`,
    about: t`Creates an image from a description.`,
  }),
  generate_video: () => ({ name: t`Generate a video` }),
  connect_app: () => ({
    name: t`Connect an app`,
    about: t`Shows a card in the chat to connect an app, such as a CRM, email or calendar.`,
  }),
  add_mcp_server: () => ({ name: t`Add a tool server` }),
  request_secret: () => ({
    name: t`Ask you for a credential`,
    about: t`Asks you to type a login or key in a protected field and keeps it for the bot to use.`,
  }),
  list_secrets: () => ({
    name: t`See saved credentials`,
    about: t`Shows the names of the saved credentials, never the values.`,
  }),
  forget_secret: () => ({ name: t`Delete a credential`, about: t`Removes a saved credential.` }),
  generate_secret: () => ({ name: t`Generate a password` }),
  secret_request: () => ({ name: t`Use a saved credential in a call` }),
  browser_navigate: () => ({
    name: t`Open a site`,
    about: t`Opens an address in the bot's browser.`,
  }),
  browser_snapshot: () => ({
    name: t`Read the open page`,
    about: t`Reads the elements of the page open in the bot's browser.`,
  }),
  browser_act: () => ({
    name: t`Click and fill in the page`,
    about: t`Clicks and fills in fields on the open page.`,
  }),
  computer_observe: () => ({
    name: t`See the screen`,
    about: t`Takes a screenshot of the bot's computer.`,
  }),
  computer_act: () => ({
    name: t`Use the screen`,
    about: t`Clicks, types and scrolls on the bot's computer screen.`,
  }),
  computer_tool_status: () => ({
    name: t`Check installed dev CLIs`,
    about: t`Checks which approved coding and deployment CLIs (Claude Code, Codex, Gemini CLI, Vercel, GitHub, Supabase) are installed on the bot's computer.`,
  }),
  computer_install_tool: () => ({
    name: t`Install approved dev CLI`,
    about: t`Installs an approved coding or deployment CLI into the bot's isolated computer, always after your approval.`,
  }),
  shell: () => ({ name: t`Bot terminal` }),
  user_computer_shell: () => ({
    name: t`Your computer's terminal`,
    about: t`Runs a command in a terminal on your computer, only after you approve it.`,
  }),
  open_path: () => ({ name: t`Open a file or address on screen` }),
  launch_app: () => ({ name: t`Open a program` }),
  remember: () => ({
    name: t`Remember a fact`,
    about: t`Notes a lasting fact in the bot's memory.`,
  }),
  propose_knowledge_update: () => ({
    name: t`Suggest a change to the knowledge base`,
    about: t`Proposes changes to the ICP, personas, offer, cases, objections or tone, which you approve in Settings → Memory.`,
  }),
  save_shared_memory: () => ({
    name: t`Save to the space memory`,
    about: t`Saves a document that every bot in the space reads.`,
  }),
  update_icp: () => ({
    name: t`Preencher o ICP`,
    about: t`Fills in the ICP and Personas in Memory while you answer Orbe's questions.`,
  }),
  search_memory: () => ({ name: t`Search memory` }),
  save_memory: () => ({ name: t`Save to smart memory` }),
  recall_memory: () => ({ name: t`Recall from smart memory` }),
  forget_memory: () => ({ name: t`Forget from memory` }),
  memory_fact_save: () => ({ name: t`Save structured memory fact` }),
  memory_fact_search: () => ({ name: t`Search structured memory facts` }),
  search_log_read: () => ({
    name: t`Inspect past searches`,
    about: t`Reads the audit log of web searches, pages opened, and signal checks already performed in this workspace.`,
  }),
  company_profile_set: () => ({ name: t`Save the company profile` }),
  onboarding_step: () => ({ name: t`Record an onboarding step` }),
  plan_set: () => ({ name: t`Show the plan` }),
  routine_no_update: () => ({ name: t`Nothing new to report` }),
  search_history: () => ({ name: t`Search old chats` }),
  read_history: () => ({ name: t`Read an old chat` }),
  schedule_create: () => ({
    name: t`Create a routine or reminder`,
    about: t`Schedules a reminder or recurring task, such as every Monday, review the hot accounts.`,
  }),
  schedule_list: () => ({ name: t`See routines`, about: t`Lists the bot's routines.` }),
  schedule_update: () => ({
    name: t`Edit a routine`,
    about: t`Changes the time or frequency of a routine, or pauses it.`,
  }),
  schedule_cancel: () => ({ name: t`Cancel a routine`, about: t`Cancels a routine.` }),
  routine_report_failure: () => ({ name: t`Report that the routine failed` }),
  task_catalog: () => ({ name: t`Bot inventory` }),
  scratchpad_list: () => ({ name: t`See to-dos` }),
  scratchpad_add: () => ({ name: t`Add a to-do` }),
  scratchpad_update: () => ({ name: t`Update a to-do` }),
  scratchpad_complete: () => ({ name: t`Complete a to-do` }),
  scratchpad_remove: () => ({ name: t`Remove a to-do` }),
  board_tickets: () => ({ name: t`See tickets` }),
  ticket_get: () => ({ name: t`Open a ticket` }),
  ticket_create: () => ({ name: t`Create a ticket` }),
  ticket_update: () => ({ name: t`Update a ticket` }),
  ticket_comment: () => ({ name: t`Comment on a ticket` }),
  skill_read: () => ({ name: t`Use a skill` }),
  skill_create: () => ({
    name: t`Create a skill`,
    about: t`Saves a reusable recipe for a repeated task.`,
  }),
  skill_update: () => ({ name: t`Edit a skill`, about: t`Edits a recipe made by the user.` }),
  skill_delete: () => ({ name: t`Delete a skill`, about: t`Deletes a recipe made by the user.` }),
  request_purchase: () => ({ name: t`Buy` }),
  purchase_status: () => ({ name: t`Purchase status` }),
  paid_request: () => ({ name: t`Paid request` }),
  cloud_agent_launch: () => ({ name: t`Start a coding agent` }),
  cloud_agent_status: () => ({ name: t`Coding agent status` }),
  cloud_agent_reply: () => ({ name: t`Reply to the coding agent` }),
  cloud_agent_cancel: () => ({ name: t`Cancel the coding agent` }),
  update_bot: () => ({ name: t`Edit its own profile` }),
  run_subagent: () => ({ name: t`Temporary helper` }),
  propose_instructions_update: () => ({
    name: t`Suggest a change to its instructions`,
    about: t`Proposes new instructions for the bot itself, which you approve.`,
  }),
  spawn_bot: () => ({ name: t`Create a bot`, about: t`Creates a new bot in the space.` }),
  archive_bot: () => ({
    name: t`Archive a bot`,
    about: t`Archives another bot of the space, keeping its history.`,
  }),
  message_bot: () => ({
    name: t`Message another bot`,
    about: t`Sends an update or a question to another bot of yours.`,
  }),
  handoff_to_bot: () => ({
    name: t`Hand over to another bot`,
    about: t`Hands the next step to another bot of the group.`,
  }),
  list_fleet: () => ({
    name: t`See the bot team`,
    about: t`Lists the bots and groups of the space.`,
  }),
  create_group: () => ({ name: t`Create a bot group`, about: t`Creates a group of 2 to 16 bots.` }),
  update_group: () => ({
    name: t`Edit a group`,
    about: t`Renames a group and changes its members.`,
  }),
  organize_bot: () => ({
    name: t`Organize the sidebar`,
    about: t`Moves or pins bots and groups in the sidebar.`,
  }),
  set_child_instructions: () => ({
    name: t`Edit another bot's instructions`,
    about: t`Replaces the instructions of another bot of the space.`,
  }),
  set_child_bot_model: () => ({
    name: t`Change another bot's model`,
    about: t`Changes the AI model of another bot.`,
  }),
  create_child_routine: () => ({
    name: t`Create a routine for another bot`,
    about: t`Schedules a routine that wakes another bot.`,
  }),
  create_space: () => ({ name: t`Create a space` }),
  connect_agent: () => ({ name: t`Connect to a third-party agent` }),
  respond_agent_connection: () => ({ name: t`Answer a connection request` }),
  message_agent: () => ({ name: t`Message a third-party agent` }),
};

const CATEGORY_TEXT: Record<BuiltinToolCategory, () => string> = {
  prospecting: () => t`Prospecting`,
  accounts: () => t`Accounts and contacts`,
  enrichment: () => t`Enrichment`,
  outreach: () => t`Messages and sequences`,
  research: () => t`Research`,
  interaction: () => t`Talking to you`,
  files: () => t`Files and media`,
  connectors: () => t`Apps`,
  secrets: () => t`Credentials`,
  computer: () => t`Browser and screen`,
  memory: () => t`Memory`,
  routines: () => t`Routines`,
  skills: () => t`Skills`,
  payments: () => t`Payments`,
  cloud_agents: () => t`Coding agents`,
  team: () => t`Bots`,
  external_agents: () => t`Other people's agents`,
};

/** The words for a tool. A name that is not a built-in one (an app's tool, say) is made readable instead. */
export function builtinToolText(name: string): ToolText {
  return isBuiltinToolName(name) ? TOOL_TEXT[name]() : { name: humanizeToolName(name) };
}

export function builtinToolCategoryName(category: BuiltinToolCategory): string {
  return CATEGORY_TEXT[category]();
}
