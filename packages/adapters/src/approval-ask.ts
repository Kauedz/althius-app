import type { ToolBatch } from "@althius/adapter-kit";
import type { CommitteeProviders, MessageBlock } from "@althius/contracts";
import {
  BOT_INSTRUCTIONS_MAX_LENGTH,
  COMMITTEE_MEMBER_CREDITS,
  CommitteeProvidersSchema,
  committeeCreditsCeiling,
  committeeCreditsForProviders,
  discoveryCredits,
} from "@althius/contracts";
import {
  batchActions,
  CARD_TITLE_ESCAPED_CHARACTERS,
  instructionUpdateDiff,
  messagingProviderName,
  redactSecrets,
  sanitizeMessagingLabel,
  toolRequiresExplicitApproval,
} from "@althius/core";
import { urlSite } from "@althius/core/egress";
import { lookupApprovedComputerCli } from "./computer-dev-tools.js";
import { criteriaFromSearchInput, type DiscoverySearchInput } from "./discovery-search-tool.js";

export const MAX_APPROVAL_SUMMARY_LENGTH = 500;
export const MAX_APPROVAL_DETAIL_LENGTH = 4_000;
/** Longer fetch URLs are refused, so an approval card always shows the whole URL it sends. */
export const MAX_FETCH_URL_LENGTH = 2_048;
/** These send data to the site their url names, so a site the run was not given is gated. */
export const SITE_SENDING_TOOLS: ReadonlySet<string> = new Set(["web_fetch", "paid_request"]);

type AskBlock = Extract<MessageBlock, { kind: "ask" }>;

/** Why a card asks (see the `reviewCode` of an ask block). */
export type ReviewCode = NonNullable<AskBlock["reviewCode"]>;

/** A fleet card built from the resolved request: a title and the lines under it. */
export type FleetCardSummary = { title: string; lines: string[] };

/**
 * The instruction card shows the whole new text, like `propose_instructions_update`, so its detail
 * holds the longest instructions plus the two length lines above them.
 */
export function approvalDetailLength(toolName: string): number {
  return toolName === "set_child_instructions"
    ? BOT_INSTRUCTIONS_MAX_LENGTH + MAX_APPROVAL_SUMMARY_LENGTH
    : MAX_APPROVAL_DETAIL_LENGTH;
}

export function buildApprovalAskBlock(
  effectId: string,
  toolName: string,
  args: Record<string, unknown>,
  secrets: string[],
  options?: { reviewCode?: ReviewCode; summary?: FleetCardSummary; batch?: ToolBatch },
): MessageBlock {
  if (options?.summary) {
    // Built from what was resolved before the effect was recorded, not from what the model typed.
    return {
      kind: "ask",
      approvalEffectId: effectId,
      text: truncate(redactSecrets(options.summary.title, secrets), MAX_APPROVAL_SUMMARY_LENGTH),
      detail: truncate(
        redactSecrets(options.summary.lines.join("\n"), secrets),
        approvalDetailLength(toolName),
      ),
      detailFormat: toolName === "set_child_instructions" ? "code" : "text",
      status: "pending",
      actions: [
        { id: "allow", label: "Allow once" },
        { id: "deny", label: "Deny" },
      ],
    };
  }
  if (toolName === "respond_agent_connection") {
    const name = sanitizeMessagingLabel(String(args.requester_name ?? "agent")).replace(
      new RegExp(CARD_TITLE_ESCAPED_CHARACTERS, "g"),
      "\\$&",
    );
    return {
      kind: "ask",
      approvalEffectId: effectId,
      text: redactSecrets(
        `${args.accept === true ? "Approve" : "Decline"} connection with “${name}”?`,
        secrets,
      ),
      detail: redactSecrets(
        `${messagingProviderName(String(args.requester_provider ?? ""))}: ${String(args.requester_address ?? "").replace(/[\r\n]/g, " ")}`,
        secrets,
      ),
      detailFormat: "text",
      status: "pending",
      actions: [
        { id: "allow", label: "Allow once" },
        { id: "deny", label: "Deny" },
      ],
    };
  }
  if (toolName === "propose_instructions_update") {
    const before = redactSecrets(String(args.previousInstructions ?? ""), secrets);
    const after = redactSecrets(String(args.instructions ?? ""), secrets);
    const reason = redactSecrets(String(args.reason), secrets);
    return {
      kind: "ask",
      approvalEffectId: effectId,
      text: "Update instructions?",
      detail: instructionUpdateDiff(before, after, reason),
      instructionUpdate: {
        botId: String(args.botId ?? ""),
        before,
        after,
        reason,
      },
      detailFormat: "code",
      status: "pending",
      actions: [
        { id: "allow", label: "Apply" },
        { id: "deny", label: "Dismiss" },
      ],
    };
  }
  if (toolName === "user_computer_shell") {
    const cwd = typeof args.cwd === "string" && args.cwd.trim() ? `cd ${args.cwd.trim()}\n` : "";
    return {
      kind: "ask",
      approvalEffectId: effectId,
      text: "Run on your computer?",
      detail: truncate(
        redactSecrets(`${cwd}${String(args.command ?? "")}`, secrets),
        MAX_APPROVAL_DETAIL_LENGTH,
      ),
      detailFormat: "code",
      status: "pending",
      actions: [
        { id: "allow", label: "Allow for this chat" },
        { id: "deny", label: "Deny" },
      ],
    };
  }
  const fetchSite = webFetchSite(toolName, args);
  const summary = describeApprovalAction(toolName, args, options?.batch);
  const detail = formatApprovalDetail(toolName, args, options?.batch);
  const safeDetail = detail ? redactSecrets(detail, secrets) : undefined;
  const title =
    searchRunAskText(toolName, args) ??
    (toolName === "create_space" ? `${summary}?` : `Review before ${summary}`);
  return {
    kind: "ask",
    approvalEffectId: effectId,
    text: truncate(redactSecrets(title, secrets), MAX_APPROVAL_SUMMARY_LENGTH),
    detail: safeDetail ? truncate(safeDetail, MAX_APPROVAL_DETAIL_LENGTH) : undefined,
    ...(fetchSite ? { site: fetchSite } : {}),
    approvalAction: approvalActionOf(toolName, args, fetchSite, options?.batch),
    ...(options?.reviewCode ? { reviewCode: options.reviewCode } : {}),
    // The numbers themselves, so each app writes the card in its reader's language.
    ...(toolName === "discovery_round_run" ? { searchRun: searchRunOf(args) } : {}),
    ...(toolName === "discovery_search" ? { searchRun: directSearchRunOf(args) } : {}),
    ...(toolName === "committee_find" ? { searchRun: committeeRunOf(args) } : {}),
    status: "pending",
    actions:
      toolName === "create_space"
        ? [
            { id: "allow", label: "Create space", outcome: "created" },
            { id: "deny", label: "Cancel", outcome: "cancelled" },
          ]
        : toolRequiresExplicitApproval(toolName) || toolName === "message_send"
          ? [
              { id: "allow", label: "Allow once" },
              { id: "deny", label: "Deny" },
            ]
          : [
              { id: "allow", label: "Allow once" },
              {
                id: "always",
                label: fetchSite ? `Always allow ${fetchSite}` : "Always allow this tool",
              },
              { id: "deny", label: "Deny" },
            ],
  };
}

/** How many people a committee search asks for: what the bot said when it is a whole number from 1 to 10, else three. */
function committeePeople(args: Record<string, unknown>): number {
  const people = Number(args.people);
  return Number.isInteger(people) && people >= 1 && people <= 10 ? people : 3;
}

/** The people of the account whose e-mail and phone are being completed, when the search is for them and not for new ones. */
function committeeContactIds(args: Record<string, unknown>): string[] {
  return Array.isArray(args.contactIds)
    ? args.contactIds
        .filter((id): id is string => typeof id === "string" && id.length > 0)
        .slice(0, 10)
    : [];
}

/** The most a committee search can cost, from the price list and not from what the bot typed. */
function committeeRunOf(args: Record<string, unknown>) {
  const contactIds = committeeContactIds(args);
  const include = Array.isArray(args.include) ? args.include : ["email", "phone"];
  const parsed = CommitteeProvidersSchema.safeParse(args.providers);
  const chosen = parsed.success ? parsed.data : undefined;
  // A detail the person did not ask for is not looked up, so it is not in the card's ceiling either.
  const withChosen = (base: CommitteeProviders): CommitteeProviders =>
    chosen
      ? {
          ...base,
          ...chosen,
          profiles: base.profiles ?? chosen.profiles,
          emails: include.includes("email") ? chosen.emails : "none",
          phones: include.includes("phone") ? chosen.phones : "none",
        }
      : base;
  if (contactIds.length > 0) {
    // Completing people already in the account: no profile is bought again, only the e-mail and the phone asked for.
    const perPerson =
      (include.includes("email") ? COMMITTEE_MEMBER_CREDITS.email : 0) +
      (include.includes("phone") ? COMMITTEE_MEMBER_CREDITS.phone : 0);
    return {
      name: String(args.company ?? "").slice(0, 200),
      credits: chosen
        ? committeeCreditsForProviders(contactIds.length, withChosen({ profiles: "none" }))
        : contactIds.length * perPerson,
      maxCompanies: 0,
      people: contactIds.length,
    };
  }
  const people = committeePeople(args);
  return {
    name: String(args.company ?? "").slice(0, 200),
    credits: chosen
      ? committeeCreditsForProviders(people, withChosen({}))
      : committeeCreditsCeiling(people),
    maxCompanies: 0,
    people,
  };
}

/** A direct search: no saved name, the count asked for, and what it reserves from the price list. */
function directSearchRunOf(args: Record<string, unknown>) {
  const asked = Number(args.exactCount ?? 10);
  const count = Number.isFinite(asked) ? Math.min(100, Math.max(1, Math.floor(asked))) : 10;
  return {
    name: "",
    credits: discoveryCredits({
      requested: count,
      criteria: criteriaFromSearchInput(args as unknown as DiscoverySearchInput),
    }).estimate,
    maxCompanies: count,
  };
}

function searchRunOf(args: Record<string, unknown>) {
  const whole = (value: unknown) =>
    typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
  return {
    name: String(args.name ?? "").slice(0, 200),
    credits: whole(args.credits),
    maxCompanies: whole(args.maxCompanies),
  };
}

/**
 * The search cards write their title in the reader's language from `searchRun`, so the stored text keeps
 * only the subject's name: a chat list preview never shows an English sentence.
 */
function searchRunAskText(toolName: string, args: Record<string, unknown>): string | undefined {
  if (toolName === "committee_find") return String(args.company ?? "").slice(0, 200);
  if (toolName === "discovery_round_run") return String(args.name ?? "").slice(0, 200);
  return undefined;
}

function webFetchSite(toolName: string, args: Record<string, unknown>): string | undefined {
  return SITE_SENDING_TOOLS.has(toolName) && typeof args.url === "string"
    ? urlSite(args.url)
    : undefined;
}

function describeApprovalAction(
  toolName: string,
  args: Record<string, unknown>,
  batchShape: ToolBatch | undefined,
): string {
  // A batch is named by the actions it runs; "…" stands for an entry that names none.
  const batch = batchShape && batchActions(batchShape, args);
  if (batch?.actions.length) {
    return [...batch.actions, ...(batch.complete ? [] : ["…"])].join(", ");
  }
  if (toolName === "delete_bot" || toolName === "archive_bot") {
    const name = args.confirm_name ?? args.confirmName;
    return name ? `${toolName.replace("_", " ")} (${String(name)})` : toolName.replace("_", " ");
  }
  if (toolName === "message_send") {
    if (
      args.channel === "linkedin" &&
      (args.linkedinKind === "connection" || args.linkedinKind === "connection_note")
    ) {
      return `sending a LinkedIn connection request to ${String(args.to ?? "")}`;
    }
    return `sending a ${String(args.channel ?? "")} message to ${String(args.to ?? "")}`;
  }
  if (toolName === "discovery_round_run") {
    return `running the search “${String(args.name ?? "")}”`;
  }
  if (toolName === "committee_find") {
    return `looking for the buying committee of “${String(args.company ?? "")}”`;
  }
  if (toolName === "descoberta_add_to_accounts") {
    const qty = Number(
      args.quantity ??
        args.quantidade ??
        args.max ??
        (Array.isArray(args.cnpjs) ? args.cnpjs.length : 10),
    );
    const count = Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : 10;
    return `importing up to ${count} companies into Minhas Contas`;
  }
  if (toolName === "create_space") {
    const name = args.name ? String(args.name) : "Untitled";
    return `Create space “${name}”`;
  }
  if (toolName === "computer_install_tool") {
    const toolId = String(args.toolId ?? "").trim();
    const spec = lookupApprovedComputerCli(toolId);
    return spec
      ? `installing ${spec.displayName} (${spec.vendor}) on this bot's computer`
      : `installing CLI “${toolId}” on this bot's computer`;
  }
  const target = webFetchSite(toolName, args) ?? pickScopeLabel(args);
  return target ? `${toolName} → ${target}` : toolName;
}

/** What the card is about as data, so the apps write its title themselves. */
function approvalActionOf(
  toolName: string,
  args: Record<string, unknown>,
  fetchSite: string | undefined,
  batchShape: ToolBatch | undefined,
): NonNullable<AskBlock["approvalAction"]> {
  const batch = batchShape && batchActions(batchShape, args);
  if (batch?.actions.length) return { tool: toolName, tools: batch.actions.slice(0, 20) };
  if (toolName === "message_send") {
    return {
      tool: toolName,
      channel: String(args.channel ?? "").slice(0, 40),
      target: String(args.to ?? "").slice(0, 2048),
      ...(args.channel === "linkedin" &&
      (args.linkedinKind === "connection" || args.linkedinKind === "connection_note")
        ? { connection: true as const }
        : {}),
    };
  }
  if (toolName === "create_space") {
    return { tool: toolName, target: String(args.name ?? "").slice(0, 2048) };
  }
  if (toolName === "delete_bot" || toolName === "archive_bot") {
    const name = args.confirm_name ?? args.confirmName;
    return { tool: toolName, ...(name ? { target: String(name).slice(0, 2048) } : {}) };
  }
  const target = fetchSite ?? pickScopeLabel(args);
  return { tool: toolName, ...(target ? { target: target.slice(0, 2048) } : {}) };
}

function formatApprovalDetail(
  toolName: string,
  args: Record<string, unknown>,
  batch: ToolBatch | undefined,
): string | undefined {
  const lines: string[] = [];
  if (toolName === "computer_install_tool") {
    const spec = lookupApprovedComputerCli(String(args.toolId ?? ""));
    if (spec) {
      return [
        `Approved package: ${spec.packageName ?? spec.binary} (${spec.vendor}).`,
        "Installs non-root into /home/althius/.local/bin inside this bot's isolated computer.",
      ].join("\n");
    }
  }
  if (toolName === "descoberta_add_to_accounts") {
    const qty = Number(
      args.quantity ??
        args.quantidade ??
        args.max ??
        (Array.isArray(args.cnpjs) ? args.cnpjs.length : 10),
    );
    const count = Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : 10;
    return [
      `Costs up to ${count} credits (1 credit per new account).`,
      "Companies already in Minhas Contas are skipped for free.",
    ].join("\n");
  }
  if (toolName === "discovery_round_run") {
    // What the run costs and brings, so the person decides with the numbers in front of them.
    return [
      `Reserves ${String(args.credits ?? "?")} credits; only the companies delivered are charged.`,
      `Finds ${String(args.maxCompanies ?? "?")} companies.`,
    ].join("\n");
  }
  if (toolName === "committee_find") {
    const run = committeeRunOf(args);
    // Completing people the account already has asks for their details, not for more people.
    return [
      `Costs up to ${run.credits} credits, given back for anyone not found.`,
      committeeContactIds(args).length > 0
        ? `Looks up the e-mail and phone of ${run.people} people already in the account.`
        : `Brings up to ${run.people} people.`,
    ].join("\n");
  }
  if (toolName === "create_space") {
    lines.push(
      "Bots, groups, chats, files, memory, and integrations in this space stay separate from other spaces.",
    );
  }
  // A fetch carries data in its path and query, so the card shows the whole URL.
  const keys = SITE_SENDING_TOOLS.has(toolName)
    ? ["url", "method", "body"]
    : [
        "channel",
        "linkedinKind",
        "collection",
        "title",
        "to",
        "recipient_email",
        "cc",
        "bcc",
        "subject",
        "amount",
        "body",
      ];
  const pushArgs = (values: Record<string, unknown>) => {
    for (const key of keys) {
      const value = values[key];
      if (value == null || value === "") continue;
      lines.push(`${key}: ${String(value)}`);
    }
  };
  const items = batch ? args[batch.items] : undefined;
  if (batch && Array.isArray(items)) {
    for (const item of items) {
      const entry = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      const action = entry[batch.action];
      lines.push((typeof action === "string" && action.trim()) || "…");
      pushArgs(objectArguments(entry[batch.arguments]));
    }
  } else {
    pushArgs(args);
  }
  if (lines.length === 0) return undefined;
  return lines.join("\n");
}

/** A batch entry's arguments, as an object or a JSON string. */
function objectArguments(value: unknown): Record<string, unknown> {
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return {};
    }
  }
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

function pickScopeLabel(args: Record<string, unknown>): string | undefined {
  for (const key of ["to", "title", "collection", "subject", "amount"]) {
    const value = args[key];
    if (value != null && value !== "") return String(value);
  }
  return undefined;
}

function truncate(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}
