import type { AgentImportPlan } from "@althius/contracts";
import { AGENT_IMPORT_MAX_TOTAL_LENGTH } from "@althius/contracts";
import { looksLikeCredential } from "./credentials.js";

export const GROK_EXPORT_FORMAT = "grok-bot-export" as const;

export const GROK_BOT_PROMPT_PT = `Exporte a configuração deste assistente em um único bloco JSON neste formato exato:
\`\`\`json
{
  "format": "grok-bot-export",
  "version": 1,
  "bots": [
    {
      "name": "nome do assistente",
      "title": "descrição curta",
      "instructions": "instruções completas",
      "memories": ["fatos importantes salvos"],
      "user_facts": ["preferências e contexto do usuário"],
      "skills": [{ "name": "nome", "description": "para que serve", "content": "passo a passo" }],
      "routines": [{ "name": "nome", "cron": "0 9 * * 1", "timezone": "America/Sao_Paulo", "prompt": "o que fazer" }],
      "apps": [{ "name": "nome-mcp", "url": "https://..." }]
    }
  ]
}
\`\`\`
Regras importantes: não altere, não pause e não apague nada neste assistente; apenas leia e exporte. Nunca inclua senhas, tokens ou chaves de API no JSON.`;

export const GROK_BOT_PROMPT_EN = `Export this assistant's configuration as a single JSON block in this exact format:
\`\`\`json
{
  "format": "grok-bot-export",
  "version": 1,
  "bots": [
    {
      "name": "assistant name",
      "title": "short description",
      "instructions": "full system instructions",
      "memories": ["important saved facts"],
      "user_facts": ["user preferences and context"],
      "skills": [{ "name": "name", "description": "what it does", "content": "playbook text" }],
      "routines": [{ "name": "name", "cron": "0 9 * * 1", "timezone": "America/Sao_Paulo", "prompt": "what to run" }],
      "apps": [{ "name": "mcp-name", "url": "https://..." }]
    }
  ]
}
\`\`\`
Important: do not change, pause, or delete anything in this assistant; only read and export it. Never include passwords, tokens, or API keys in the JSON.`;

const EXTRA_KEY_PATTERNS = [/\be2b_[A-Za-z0-9_-]{12,}/, /\bapify_api_[A-Za-z0-9_-]{12,}/];

function containsAnySecret(text: string): boolean {
  if (!text) return false;
  if (looksLikeCredential(text)) return true;
  return EXTRA_KEY_PATTERNS.some((pattern) => pattern.test(text));
}

function stripCodeFences(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*\r?\n([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  return raw.trim();
}

function sliceOuterObject(raw: string): string | null {
  const start = raw.indexOf("{");
  if (start === -1) return null;
  const end = raw.lastIndexOf("}");
  if (end <= start) return null;
  return raw.slice(start, end + 1);
}

function repairChatJson(raw: string): string {
  return raw
    .replaceAll("\u201C", '"')
    .replaceAll("\u201D", '"')
    .replaceAll("\u2018", "'")
    .replaceAll("\u2019", "'")
    .replace(/,\s*([}\]])/g, "$1");
}

function parseJsonTolerant(
  rawText: string,
): { value: Record<string, unknown> } | { error: string } {
  const stripped = stripCodeFences(rawText);
  const directSlice = sliceOuterObject(stripped);
  const repairedSlice = sliceOuterObject(repairChatJson(stripped));
  const candidates = [directSlice, repairedSlice].filter(
    (item): item is string => typeof item === "string" && item.length > 0,
  );
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return { value: parsed as Record<string, unknown> };
      }
    } catch {
      // Try next tolerant representation.
    }
  }
  return {
    error:
      "The Grok Bot JSON appears truncated or malformed. Copy the complete reply and try again.",
  };
}

export interface GrokRoutineCandidate {
  id: string;
  title: string;
  name: string;
  cron: string;
  timezone?: string;
  prompt: string;
}

export interface GrokAppCandidate {
  id: string;
  title: string;
  slug: string;
  url: string;
}

export interface GrokParseResult {
  plan: AgentImportPlan;
  routines: GrokRoutineCandidate[];
  apps: GrokAppCandidate[];
}

function safeSlug(raw: string, fallback: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return clean || fallback;
}

export function isGrokBotExportPayload(rawText: string): boolean {
  return rawText.includes(GROK_EXPORT_FORMAT);
}

export function parseGrokBotImport(rawText: string): GrokParseResult | { error: string } {
  if (rawText.length > AGENT_IMPORT_MAX_TOTAL_LENGTH) {
    return { error: "The Grok Bot export is too large to import (max 4 MB)." };
  }
  const parsed = parseJsonTolerant(rawText);
  if ("error" in parsed) return parsed;
  const doc = parsed.value;
  if (doc.format !== GROK_EXPORT_FORMAT || doc.version !== 1 || !Array.isArray(doc.bots)) {
    return {
      error: "Not a valid grok-bot-export v1 JSON document.",
    };
  }
  const bot = doc.bots.find((entry): entry is Record<string, unknown> =>
    Boolean(entry && typeof entry === "object" && !Array.isArray(entry)),
  );
  if (!bot) {
    return { error: "No assistant entries found in the Grok Bot export." };
  }

  const skipped: AgentImportPlan["skipped"] = [];
  const rawName =
    typeof bot.name === "string" && bot.name.trim() ? bot.name.trim() : "Imported bot";
  const rawTitle = typeof bot.title === "string" ? bot.title.trim() : "";

  const instructions: AgentImportPlan["instructions"] = [];
  const rawInstructions = typeof bot.instructions === "string" ? bot.instructions.trim() : "";
  if (rawInstructions) {
    if (containsAnySecret(rawInstructions)) {
      skipped.push({ path: "instructions", reason: "credential_removed" });
    } else {
      instructions.push({
        id: "grok:instructions:0",
        title: "Instructions",
        content: rawInstructions,
        role: "persona",
        stock: false,
        mentions: [],
      });
    }
  }

  const memory: AgentImportPlan["memory"] = [];
  const pushMemoryList = (entries: unknown, prefix: string) => {
    if (!Array.isArray(entries)) return;
    entries.forEach((item, index) => {
      let path = `${prefix}-${index + 1}.md`;
      let title = `${prefix} ${index + 1}`;
      let content = "";
      if (typeof item === "string") {
        content = item.trim();
      } else if (item && typeof item === "object" && !Array.isArray(item)) {
        const obj = item as Record<string, unknown>;
        if (typeof obj.path === "string" && obj.path.trim()) path = obj.path.trim();
        if (typeof obj.title === "string" && obj.title.trim()) title = obj.title.trim();
        if (typeof obj.content === "string") content = obj.content.trim();
      }
      if (!content) return;
      if (containsAnySecret(`${title}\n${content}`)) {
        skipped.push({ path, reason: "credential_removed" });
        return;
      }
      memory.push({
        id: `grok:${prefix}:${index}`,
        title,
        content,
        path,
        spacePath: path,
        stock: false,
      });
    });
  };
  pushMemoryList(bot.memories, "memory");
  pushMemoryList(bot.user_facts, "user-fact");

  const skills: AgentImportPlan["skills"] = [];
  if (Array.isArray(bot.skills)) {
    bot.skills.forEach((rawSkill, index) => {
      if (!rawSkill || typeof rawSkill !== "object" || Array.isArray(rawSkill)) return;
      const obj = rawSkill as Record<string, unknown>;
      const title =
        typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : `Skill ${index + 1}`;
      const description = typeof obj.description === "string" ? obj.description.trim() : "";
      const content = typeof obj.content === "string" ? obj.content.trim() : "";
      if (!content) return;
      if (containsAnySecret(`${title}\n${description}\n${content}`)) {
        skipped.push({ path: `skills/${title}`, reason: "credential_removed" });
        return;
      }
      skills.push({
        id: `grok:skill:${index}`,
        title,
        name: safeSlug(title, `skill-${index + 1}`),
        description,
        content,
        warnings: ["runs_code"],
        status: { kind: "needs_setup", needs: [{ kind: "turn_on" }] },
      });
    });
  }

  const routines: GrokRoutineCandidate[] = [];
  const routinePlanItems: AgentImportPlan["routines"] = [];
  if (Array.isArray(bot.routines)) {
    bot.routines.forEach((rawRoutine, index) => {
      if (!rawRoutine || typeof rawRoutine !== "object" || Array.isArray(rawRoutine)) return;
      const obj = rawRoutine as Record<string, unknown>;
      const title =
        typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : `Routine ${index + 1}`;
      const cron = typeof obj.cron === "string" ? obj.cron.trim() : "";
      const timezone = typeof obj.timezone === "string" ? obj.timezone.trim() : undefined;
      const prompt = typeof obj.prompt === "string" ? obj.prompt.trim() : "";
      if (!cron || !prompt) {
        skipped.push({ path: `routines/${title}`, reason: "unsupported" });
        return;
      }
      if (containsAnySecret(`${title}\n${prompt}`)) {
        skipped.push({ path: `routines/${title}`, reason: "credential_removed" });
        return;
      }
      const id = `grok:routine:${index}`;
      routines.push({ id, title, name: title, cron, timezone, prompt });
      routinePlanItems.push({
        id,
        title,
        content: `${cron} (${timezone ?? "UTC"})\n\n${prompt}`,
        warnings: ["changed_schedule"],
        status: { kind: "needs_setup", needs: [{ kind: "turn_on" }] },
      });
    });
  }

  const apps: GrokAppCandidate[] = [];
  const mcpServers: AgentImportPlan["mcpServers"] = [];
  if (Array.isArray(bot.apps)) {
    bot.apps.forEach((rawApp, index) => {
      if (!rawApp || typeof rawApp !== "object" || Array.isArray(rawApp)) return;
      const obj = rawApp as Record<string, unknown>;
      const serializedApp = JSON.stringify(obj);
      const title =
        typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : `App ${index + 1}`;
      if (containsAnySecret(serializedApp)) {
        skipped.push({ path: `apps/${title}`, reason: "credential_removed" });
        return;
      }
      const rawUrl = typeof obj.url === "string" ? obj.url.trim() : "";
      let validHttps = false;
      try {
        validHttps = rawUrl.length > 0 && new URL(rawUrl).protocol === "https:";
      } catch {
        validHttps = false;
      }
      if (!validHttps) {
        skipped.push({ path: `apps/${title}`, reason: "unsupported" });
        return;
      }
      const id = `grok:app:${index}`;
      const slug = safeSlug(title, `app-${index + 1}`);
      apps.push({ id, title, slug, url: rawUrl });
      mcpServers.push({
        id,
        title,
        name: slug,
        content: rawUrl,
        warnings: ["needs_setup"],
        status: { kind: "needs_setup", needs: [{ kind: "turn_on" }] },
      });
    });
  }

  return {
    plan: {
      source: "grok",
      suggestedName: rawName.slice(0, 80),
      suggestedDescription: containsAnySecret(rawTitle) ? "" : rawTitle.slice(0, 240),
      instructions,
      memory,
      skills,
      model: null,
      mcpServers,
      routines: routinePlanItems,
      apiKeys: [],
      skipped,
    },
    routines,
    apps,
  };
}
