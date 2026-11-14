import { AccountStageSchema } from "@althius/contracts";
import type { PrismaClient } from "@althius/db";
import {
  getAccountDetailRow,
  getPlatformCredits,
  listAccountNotes,
  toAccountDetailDto,
} from "@althius/db";
import { getLogger } from "@althius/logging";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import * as z from "zod";
import { accountList, contactList, discoveryRoundList } from "./account-tools.js";

/**
 * The tools another assistant (Claude, ChatGPT, Grok) gets once a person connects it. Reading only, for one space.
 * Every answer is built field by field here, so nothing a service or a vendor returned travels to an outside
 * assistant by accident, and an error never carries more than a fixed sentence.
 */
export const ASSISTANT_TOOL_NAMES = [
  "search_accounts",
  "get_account",
  "list_saved_searches",
  "get_credits",
] as const;
export type AssistantToolName = (typeof ASSISTANT_TOOL_NAMES)[number];

export type AssistantServerDeps = {
  prisma: PrismaClient;
  /** Whose space this is. The caller has already checked the person still belongs to it. */
  actor: { userId: string; spaceId: string };
  /** Called once per tool call with the name and whether it worked; never with what was asked or answered. */
  onCall?: ((call: { tool: AssistantToolName; ok: boolean }) => void | Promise<void>) | undefined;
  now?: (() => Date) | undefined;
};

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const FAILED = "Something went wrong. Try again in a moment.";
const NOT_FOUND = "Account not found.";

function reply(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

function refusal(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

export function createAssistantServer(deps: AssistantServerDeps): McpServer {
  const now = deps.now ?? (() => new Date());
  const { spaceId } = deps.actor;
  const server = new McpServer({ name: "althius", version: "1.0.0" });
  const tools = { prisma: deps.prisma };

  /** Runs one tool, tells the audit how it ended, and turns any failure into the same fixed sentence. */
  const run = (tool: AssistantToolName, body: () => Promise<CallToolResult>) => async () => {
    let result: CallToolResult;
    try {
      result = await body();
    } catch (error) {
      getLogger().error("assistant.tool.failed", error);
      result = refusal(FAILED);
    }
    await Promise.resolve(deps.onCall?.({ tool, ok: !result.isError })).catch(() => undefined);
    return result;
  };

  server.registerTool(
    "search_accounts",
    {
      title: "Search accounts",
      description:
        "Lists the companies saved in the user's Accounts, newest first, 50 at a time. Pass part of a name or a domain as query to find one. Use the returned id with get_account.",
      inputSchema: {
        query: z.string().trim().max(200).optional().describe("Part of a company name or domain."),
        stage: z
          .enum(AccountStageSchema.options)
          .optional()
          .describe("Only accounts in this stage."),
        cursor: z.string().max(300).optional().describe("nextCursor from the previous page."),
      },
      annotations: READ_ONLY,
    },
    (input) =>
      run("search_accounts", async () => {
        const found = await accountList(tools, {
          spaceId,
          q: input.query,
          stage: input.stage,
          cursor: input.cursor,
        });
        if ("error" in found) return refusal(String(found.error));
        return reply({
          accounts: found.accounts.map((account) => ({
            id: account.id,
            name: account.name,
            domain: account.domain,
            segment: account.segment,
            stage: account.stage,
            fit: account.fit,
            hotSignals: account.hotSignals,
            lastSignal: account.lastSignal
              ? { phrase: account.lastSignal.phrase, at: account.lastSignal.firedAt }
              : null,
            lastContactAt: account.lastContactAt,
            contacts: account.contactCount,
            updatedAt: account.updatedAt,
          })),
          ...("nextCursor" in found && found.nextCursor ? { nextCursor: found.nextCursor } : {}),
        });
      })(),
  );

  server.registerTool(
    "get_account",
    {
      title: "Get account",
      description:
        "One saved company with what the registry says about it, its contacts and the notes the team wrote about it.",
      inputSchema: { accountId: z.string().trim().min(1).max(100) },
      annotations: READ_ONLY,
    },
    ({ accountId }) =>
      run("get_account", async () => {
        const row = await getAccountDetailRow(deps.prisma, spaceId, accountId);
        // An archived account is out of the assistants' tools, like the bots' own.
        if (!row || row.archivedAt) return refusal(NOT_FOUND);
        const account = toAccountDetailDto(row, now());
        const [notes, contacts] = await Promise.all([
          listAccountNotes(deps.prisma, spaceId, accountId),
          contactList(tools, { spaceId, accountId }),
        ]);
        const registry = account.registry;
        return reply({
          id: account.id,
          name: account.name,
          domain: account.domain,
          segment: account.segment,
          stage: account.stage,
          fit: account.fit,
          cnpj: account.legalIdentifier,
          hotSignals: account.hotSignals,
          lastContactAt: account.lastContactAt,
          assignedTo: account.assignedUserName ?? null,
          inCrm: account.crmName ? { name: account.crmName, url: account.crmUrl } : null,
          company: registry
            ? {
                legalName: registry.legalName,
                tradeName: registry.tradeName ?? null,
                status: registry.status,
                mainActivity: registry.mainActivity ?? null,
                size: registry.size ?? null,
                capital: registry.capital ?? null,
                headOffice: registry.branch ? registry.branch === "matriz" : null,
              }
            : null,
          location: account.location
            ? {
                street: account.location.street ?? null,
                number: account.location.number ?? null,
                district: account.location.district ?? null,
                city: account.location.city ?? null,
                state: account.location.state ?? null,
                postalCode: account.location.postalCode ?? null,
              }
            : null,
          contacts:
            "contacts" in contacts
              ? contacts.contacts.map((contact) => ({
                  name: contact.name,
                  role: contact.role,
                  email: contact.email,
                  phone: contact.phone,
                  linkedin: contact.linkedinUrl,
                  committeeRole: contact.committeeRole,
                }))
              : [],
          notes: notes.map((note) => ({
            text: note.body,
            author: note.authorName ?? null,
            at: note.occurredAt.toISOString(),
            from: note.source === "crm" ? "crm" : "team",
          })),
        });
      })(),
  );

  server.registerTool(
    "list_saved_searches",
    {
      title: "List saved searches",
      description:
        "The company searches the team saved to run again, with their filters, how often they run and how many credits a run takes.",
      annotations: READ_ONLY,
    },
    run("list_saved_searches", async () => {
      const { rounds } = await discoveryRoundList(tools, { spaceId });
      return reply({
        searches: rounds.map((round) => ({
          id: round.id,
          name: round.name,
          filters: round.criteria,
          maxCompanies: round.maxCompanies,
          creditsPerRun: round.creditsPerRun,
          frequency: round.frequency,
          enabled: round.enabled,
          lastRun: round.lastRun,
        })),
      });
    }),
  );

  server.registerTool(
    "get_credits",
    {
      title: "Get credits",
      description: "How many credits the workspace has left this month and when they renew.",
      annotations: READ_ONLY,
    },
    run("get_credits", async () => {
      const space = await deps.prisma.space.findUnique({
        where: { id: spaceId },
        select: { organizationId: true },
      });
      if (!space) return refusal(FAILED);
      const credits = await getPlatformCredits(deps.prisma, space.organizationId, now());
      return reply({
        available: credits.balance.total,
        monthlyAllowance: credits.monthlyAllowance,
        renewsAt: credits.resetsAt.toISOString(),
      });
    }),
  );

  return server;
}

/**
 * Answers one request of an assistant. Nothing is kept between requests: each gets its own server, so any instance
 * can answer any of them and no session has to be found again.
 */
export async function serveAssistantRequest(
  request: Request,
  deps: AssistantServerDeps,
): Promise<Response> {
  const server = createAssistantServer(deps);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await server.close().catch(() => undefined);
  }
}
