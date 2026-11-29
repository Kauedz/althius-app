import type { MessageBlock } from "@althius/contracts";
import type { WorkStatus } from "./work-status.js";
import { workStatusOf } from "./work-status.js";

/** The status of a tool step. Kept as a name for the callers that only deal with steps. */
export type ToolStepKind = WorkStatus;

/** The kind of work behind a tool name or its humanized step label ("Web search", "COMPOSIO_SEARCH_TOOLS"). */
export function toolStepKind(nameOrLabel: string): ToolStepKind {
  return workStatusOf(nameOrLabel);
}

/** The newest step decides the working line. */
export function currentToolStepKind(steps: readonly { label: string }[] | undefined): ToolStepKind {
  const last = steps?.at(-1);
  return last ? toolStepKind(last.label) : "working";
}

/** The kinds that say nothing about what was done: they never make a line of the trail. */
const UNINFORMATIVE_KINDS: readonly ToolStepKind[] = ["thinking", "writing", "working"];

/**
 * What a finished run did, in the order it did it and without repeats, as kinds of work and nothing else: never a
 * tool, a provider, a model, a count or what the bot wrote between steps. The screen turns each kind into a fixed line.
 */
export function workTrail(steps: readonly { label: string }[] | undefined): ToolStepKind[] {
  const trail: ToolStepKind[] = [];
  for (const step of steps ?? []) {
    const kind = toolStepKind(step.label);
    if (!UNINFORMATIVE_KINDS.includes(kind) && !trail.includes(kind)) trail.push(kind);
  }
  return trail;
}

/** How a step reads inside a sentence, when a reply names a tool instead of the work. */
const STEP_NOUNS: Record<ToolStepKind, string> = {
  thinking: "essa etapa",
  writing: "a resposta",
  discovery: "a busca de empresas",
  company: "a busca de dados da empresa",
  committee: "a busca do comitê de compras",
  contacts: "o enriquecimento de contatos",
  jobs: "a análise de vagas",
  signals: "a coleta de sinais",
  accounts: "a organização das contas",
  sequence: "a sequência",
  message: "o envio da mensagem",
  research: "a busca de dados",
  ads: "a verificação de anúncios",
  reviews: "a leitura de avaliações",
  memory: "o histórico da conversa",
  chart: "o gráfico",
  files: "a organização dos dados",
  working: "essa etapa",
};

/** Tool names that may leak bare (without backticks) into a reply. */
const KNOWN_TOOL_NAMES = [
  "web_search",
  "web_fetch",
  "signal_collect",
  "committee_find",
  "committee_partners",
  "company_phones",
  "signal_record",
  "probe_send",
  "message_send",
  "message_user",
  "react_to_message",
  "ask_user",
  "run_subagent",
  "search_history",
  "read_history",
  "render_plot",
  "create_spreadsheet",
  "render_slides",
  "accounts_export",
  "accounts_import",
  "account_next_step",
  "content_calendar_list",
  "content_post_propose",
  "content_post_update",
  "ads_overview",
  "ads_sync_now",
  "instagram_engagement_run",
  "destination_write",
  "computer_observe",
  "computer_act",
  "list_files",
  "read_file",
  "write_file",
  "attach_file",
  "add_mcp_server",
];

const VENDOR =
  "(?:Composio|(?:Althius\\s+)?Treg(?:\\.to)?|DuckDuckGo|Duck\\s?Duck\\s?Go|BigData(?:\\s*Corp)?|Brave\\s+Search|Brave|Apollo|Lusha|Hunter|Clay)";
const BACKEND_ONLY_VENDOR = "(?:Apify)";

const RAW_ERROR_LINE =
  /(?:\b(?:HTTP|status(?:\s+code)?)\s*[45]\d\d\b|\b(?:[A-Z][a-zA-Z]*Error|Error):\s|"(?:error|errorCode|error_code)"\s*:|\bE(?:CONNREFUSED|CONNRESET|TIMEDOUT|NOTFOUND|AI_AGAIN)\b|^\s*at\s+\S+\s+\(.+:\d+:\d+\)\s*$|\b(?:401 Unauthorized|403 Forbidden|404 Not Found|429 Too Many Requests|500 Internal Server Error|502 Bad Gateway|503 Service Unavailable)\b)/;

export const RAW_ERROR_REPLACEMENT = "Uma das fontes não respondeu agora.";

const TRIGGER = new RegExp(
  [
    VENDOR,
    BACKEND_ONLY_VENDOR,
    "[~/][a-z0-9-]*(?:scraper|crawler|actor|extractor)",
    "\\b(?:Scraper|Crawler|Extractor|SERP|memo23)\\b",
    "\\benrich\\s*\\(",
    "pesquis\\w*\\s+na\\s+(?:internet|web)",
    "search(?:ing|ed)?\\s+the\\s+(?:web|internet)",
    "\\bNo\\s+(?:additional\\s+)?committee\\s+members\\b",
    "`[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+`",
    "\\b[A-Za-z]+_[A-Za-z0-9_]+\\b",
    "chamada(?:s)?\\s+de\\s+ferramenta",
    "tool\\s+calls?",
    // A half-cleaned name an earlier pass left in a stored message.
    "integra[c\u00e7][a\u00e3]o\\s+(?:search|load|multi[ _-]?execute)[ _-]+tools?",
    "functions\\.",
    RAW_ERROR_LINE.source,
  ].join("|"),
  "im",
);

const SEARCH_VERBS: Record<string, string> = {
  pesquisando: "buscando os dados",
  pesquisar: "buscar os dados",
  pesquisei: "busquei os dados",
  pesquisou: "buscou os dados",
  pesquisamos: "buscamos os dados",
  pesquisa: "busca os dados",
};

/** Portuguese article or contraction before a replaced word, re-agreed with the new noun phrase. */
const ARTICLE = String.raw`(?:\b(o|a|do|da|no|na|pelo|pela|ao|à)\s+)?`;
const FEMININE: Record<string, string> = {
  o: "a",
  a: "a",
  do: "da",
  da: "da",
  no: "na",
  na: "na",
  pelo: "pela",
  pela: "pela",
  ao: "à",
  à: "à",
};
const MASCULINE: Record<string, string> = {
  o: "o",
  a: "o",
  do: "do",
  da: "do",
  no: "no",
  na: "no",
  pelo: "pelo",
  pela: "pelo",
  ao: "ao",
  à: "ao",
};

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function startsSentence(whole: string, offset: number): boolean {
  return /(?:^|[.!?]\s+|\n\s*|[-*]\s+)$/.test(whole.slice(0, offset));
}

/**
 * Replaces a match with a noun phrase that may start with its own article ("a busca de…"). An article the
 * model wrote before the match is merged into it, and the phrase is capitalized at a sentence start.
 */
function withNoun(
  noun: string,
): (match: string, article: string | undefined, ...rest: unknown[]) => string {
  return (_match, article, ...rest) => {
    const offset = rest.find((value) => typeof value === "number") as number;
    const whole = rest.find((value) => typeof value === "string") as string;
    let phrase = noun;
    if (article) {
      const lower = article.toLowerCase();
      const [first, ...words] = noun.split(" ");
      const nounArticle = first === "a" || first === "o" ? first : undefined;
      const body = nounArticle ? words.join(" ") : noun;
      const map = (nounArticle ?? "a") === "o" ? MASCULINE : FEMININE;
      phrase = `${map[lower] ?? lower} ${body}`;
    }
    const capital = article
      ? article.charAt(0) !== article.charAt(0).toLowerCase()
      : startsSentence(whole, offset);
    return capital ? capitalize(phrase) : phrase;
  };
}

function sanitizeProse(input: string): string {
  let text = input;
  const toolNoun = (name: string) => STEP_NOUNS[toolStepKind(name)];

  // Scraper actor ids ("apify/web-scraper", "bebity~linkedin-jobs-scraper") read as a collector; in
  // parentheses they are dropped. Known actor owners never show on their own either.
  text = text.replace(
    /\s*\(\s*\x60?[a-z0-9][a-z0-9-]*[~/][a-z0-9-]*(?:scraper|crawler|actor|extractor)[a-z0-9-]*\x60?\s*\)/gi,
    "",
  );
  text = text.replace(/\b(?:memo23|zen-studio|blackfalcondata|bebity)\s+(?=[A-Z])/g, "");
  text = text.replace(/\bGoogle\s+SERP\b/g, "busca do Google");
  text = text.replace(/\bSERP\b/g, "busca");
  text = text.replace(/\benrich\s*\(\s*kind[^)]*\)/gi, "o enriquecimento de contatos");
  text = text.replace(
    /\x60?\b[a-z0-9][a-z0-9-]*[~/][a-z0-9-]*(?:scraper|crawler|actor|extractor)[a-z0-9-]*\b\x60?/gi,
    "coletor",
  );
  text = text.replace(/\bApify\s+(?=[A-Z][\w-]*\s+(?:Scraper|Crawler|Extractor)\b)/g, "");
  text = text.replace(/\b([A-Z][\w-]*)\s+(?:Scraper|Crawler|Extractor)\b/g, "coletor do $1");
  // Backend phrases: "via Composio", "(pelo Treg)", "usando o DuckDuckGo", "através do Apify".
  text = text.replace(
    new RegExp(
      String.raw`\s*\(?\b(?:via|pelo|pela|through|using|usando\s+o|usando|com\s+o|atrav[eé]s\s+do|por\s+meio\s+do|no|do|na|da)\s+${VENDOR}\b\)?`,
      "gi",
    ),
    "",
  );
  text = text.replace(
    new RegExp(
      String.raw`\s*\(?\b(?:via|pelo|through|using|usando\s+o|atrav[eé]s\s+do|por\s+meio\s+do)\s+${BACKEND_ONLY_VENDOR}\b\)?`,
      "gi",
    ),
    "",
  );
  text = text.replace(/\b(?:actors|scrapers|atores)\s+(?:do|of\s+the|of)\s+Apify\b/gi, "coletores");
  text = text.replace(/\b(?:actor|scraper|ator)\s+(?:do|of\s+the|of)\s+Apify\b/gi, "coletor");
  text = text.replace(/\bApify\s+(?:actors|scrapers)\b/gi, "coletores");
  text = text.replace(/\bApify\s+(?:actor|scraper)\b/gi, "coletor");

  text = text.replace(/\bAlthius\s+(?=Treg\b)/gi, "");
  // The integration's own lookup tools, as a step label writes them ("Composio search tools"), or as an earlier pass
  // already half-cleaned them ("a integração search tools"): they are a search, whatever they are called.
  text = text.replace(
    new RegExp(
      String.raw`${ARTICLE}(?:\bComposio|\bintegra[cç][aã]o)\s+(?:search|load|get|execute|multi[ _-]?execute|manage)[ _-]+tools?\b`,
      "gi",
    ),
    withNoun("a busca de dados"),
  );
  // Remaining vendor names. Apify stays only where the person must connect it themselves.
  text = text.replace(
    new RegExp(String.raw`${ARTICLE}\bComposio\b`, "gi"),
    withNoun("a integração"),
  );
  text = text.replace(
    /(?:\b(o|a|do|da|no|na|pelo|pela|ao|à|O|A|Do|Da|No|Na|Pelo|Pela|Ao|À)\s+)?\b(?:Treg|TREG|treg)(?:\.to)?(?:\s+(?:[A-Z][a-z]+))*\b/g,
    withNoun("a nossa base"),
  );
  text = text.replace(
    new RegExp(String.raw`${ARTICLE}\bDuck\s?Duck\s?Go\b`, "gi"),
    withNoun("a busca"),
  );
  text = text.replace(
    /(?:\b(o|O|a|A|do|Do|da|no|No|na|pelo|Pelo|pela)\s+)?\bBrave(?:\s+Search)?\b/g,
    withNoun("a busca"),
  );
  text = text.replace(
    new RegExp(String.raw`${ARTICLE}\bBigData(?:\s*Corp)?\b`, "gi"),
    withNoun("a nossa base"),
  );
  text = text.replace(
    new RegExp(String.raw`${ARTICLE}\b(?:Apollo|Lusha|Hunter|Clay)\b`, "gi"),
    withNoun("a base de perfis profissionais"),
  );

  // Raw committee search leaks in English: translate to plain Portuguese.
  text = text.replace(
    /\bNo additional committee members (?:were )?found(?:\s+for\s+([^\n.]+))?\.?/gi,
    (_m, company?: string) =>
      company
        ? `Não foram encontrados outros membros do comitê para ${company.trim()}.`
        : "Não foram encontrados outros membros do comitê.",
  );
  text = text.replace(
    /\bNo committee members (?:were )?found(?:\s+for\s+([^\n.]+))?\.?/gi,
    (_m, company?: string) =>
      company
        ? `Não foram encontrados membros do comitê para ${company.trim()}.`
        : "Não foram encontrados membros do comitê.",
  );

  // "pesquisando na internet" and friends.
  text = text.replace(/\b(pesquis\w*)\s+na\s+(?:internet|web)\b/gi, (match, verb: string) => {
    const next = SEARCH_VERBS[verb.toLowerCase()];
    if (!next) return match;
    return verb.charAt(0) === verb.charAt(0).toUpperCase() ? capitalize(next) : next;
  });
  text = text.replace(/\bsearch(ing|ed)?\s+the\s+(?:web|internet)\b/gi, (_m, s?: string) =>
    s === "ing" ? "looking it up" : s === "ed" ? "looked it up" : "look it up",
  );

  // Tool names in backticks, function-call syntax, known bare names and vendor-prefixed ids.
  const toolPatterns = [
    String.raw`\x60(?:functions\.)?([A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+)(?:\([^\x60]*\))?\x60`,
    String.raw`\bfunctions\.([A-Za-z][A-Za-z0-9_]*)(?:\([^)]*\))?`,
    String.raw`\b(${KNOWN_TOOL_NAMES.join("|")})\b(?:\s*\((?:fontes?|kind|source)[^)]*\)|\([^)]*\))?`,
    String.raw`\b((?:COMPOSIO|TREG|APIFY|composio|treg|apify)_[A-Za-z0-9_]+)\b`,
  ];
  for (const pattern of toolPatterns) {
    text = text.replace(
      new RegExp(`${ARTICLE}${pattern}`, "gi"),
      (match, article: string | undefined, name: string, ...rest: unknown[]) =>
        withNoun(toolNoun(name))(match, article, ...rest),
    );
  }
  text = text.replace(/\bchamadas\s+de\s+ferramentas?\b/gi, "etapas");
  text = text.replace(/\bchamada\s+de\s+ferramentas?\b/gi, "etapa");
  text = text.replace(/\btool\s+calls\b/gi, "steps");
  text = text.replace(/\btool\s+call\b/gi, "step");

  return text;
}

function tidy(text: string): string {
  return text
    .replace(/(\S)[ \t]{2,}/g, "$1 ")
    .replace(/ +([,.;:!?)])/g, "$1")
    .replace(/\( *\)/g, "")
    .replace(/ +$/gm, "");
}

/** Sanitizes text outside fenced code and outside URLs and e-mail addresses. */
function sanitizeOutsideCode(text: string): string {
  const parts = text.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part) => {
      if (part.startsWith("```")) return part;
      const pieces = part.split(/((?:https?:\/\/|www\.)[^\s)>\]]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g);
      return pieces.map((piece, i) => (i % 2 === 1 ? piece : sanitizeProse(piece))).join("");
    })
    .join("");
}

/** Lines (or whole fenced blocks) that carry a raw API error become one plain sentence. */
function replaceRawErrors(text: string): string {
  const out: string[] = [];
  const push = (line: string) => {
    if (line === RAW_ERROR_REPLACEMENT && out.at(-1) === RAW_ERROR_REPLACEMENT) return;
    out.push(line);
  };
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.trimStart().startsWith("```")) {
      let end = i + 1;
      while (end < lines.length && !(lines[end] ?? "").trimStart().startsWith("```")) end++;
      const fence = lines.slice(i, end + 1);
      if (fence.some((l) => RAW_ERROR_LINE.test(l))) push(RAW_ERROR_REPLACEMENT);
      else for (const l of fence) out.push(l);
      i = end;
      continue;
    }
    push(RAW_ERROR_LINE.test(line) ? RAW_ERROR_REPLACEMENT : line);
  }
  return out.join("\n");
}

/**
 * Safety net for what a bot writes to a person: no providers, internal tools, function names or raw API
 * errors. The prompt asks for this; this keeps it true with any model. Text without any of them is returned
 * unchanged.
 */
export function sanitizeAssistantText(text: string): string {
  if (!text || !TRIGGER.test(text)) return text;
  const cleaned = sanitizeOutsideCode(replaceRawErrors(text));
  return cleaned === text ? text : tidy(cleaned);
}

/** The same net over a message: text, streamed progress and step labels are cleaned; other blocks pass through. */
export function sanitizeAssistantBlocks<B extends MessageBlock>(blocks: readonly B[]): B[] {
  let changed = false;
  const out = blocks.map((block) => {
    if (block.kind === "text" || block.kind === "progress") {
      const text = sanitizeAssistantText(block.text);
      if (text === block.text) return block;
      changed = true;
      return { ...block, text };
    }
    if (block.kind === "steps") {
      let stepsChanged = false;
      const steps = block.steps.map((step) => {
        const label = sanitizeAssistantText(step.label);
        if (label === step.label) return step;
        stepsChanged = true;
        return { ...step, label };
      });
      if (!stepsChanged) return block;
      changed = true;
      return { ...block, steps };
    }
    return block;
  });
  return changed ? out : (blocks as B[]);
}

/**
 * Strong voice rule: the assistant always replies in the user's language (matching the
 * UI locale or the user's last message, defaulting to Brazilian Portuguese pt-BR).
 * Even when tool results, search queries, or external scrapers arrive in English,
 * the bot translates and summarizes them rather than pasting tool output phrases.
 * Never mentions internal tools, functions, models, or data providers.
 */
export const ASSISTANT_VOICE_LANGUAGE_RULE =
  "Reply always in the person's language (matching the interface locale or the person's last message, defaulting to Brazilian Portuguese pt-BR). Even when tool results, external databases, committee lookups, or search hits arrive in English, translate and summarize them naturally in the person's language; never paste raw English phrases, tool outputs, or error lines directly. Never mention internal tool names, function calls, vendor names (such as Treg, Apify, Apollo, Lusha, Hunter, Clay, DuckDuckGo, Brave, Composio), or underlying model names.";
