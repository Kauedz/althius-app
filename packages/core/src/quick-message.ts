import type { MessageBlock } from "@althius/contracts";

/** Longest message, in characters, that can be a quick one. */
export const QUICK_MESSAGE_MAX_CHARS = 160;

/**
 * Words that ask the bot to act on something: send, create, search, change. A message with one of these goes to the
 * main model, which is better at using tools. Matched on the word's start, without accents, in Portuguese and English.
 */
const ACTION_STEMS = [
  "envi",
  "mand",
  "cri",
  "cadastr",
  "agend",
  "marc",
  "busc",
  "pesquis",
  "procur",
  "exclu",
  "apag",
  "delet",
  "atualiz",
  "edit",
  "salv",
  "escrev",
  "redij",
  "ger",
  "analis",
  "resum",
  "compar",
  "traduz",
  "program",
  "execut",
  "rod",
  "abr",
  "fech",
  "instal",
  "configur",
  "conect",
  "import",
  "export",
  "adicion",
  "remov",
  "mov",
  "enriquec",
  "qualific",
  "prospect",
  "sequenc",
  "send",
  "create",
  "schedul",
  "search",
  "find",
  "remove",
  "update",
  "write",
  "draft",
  "generat",
  "analy",
  "summar",
  "compar",
  "translat",
  "run",
  "open",
  "install",
  "connect",
  "add",
  "move",
  "enrich",
  "qualify",
];

const ACTION_WORD = new RegExp(`(?:^|[^\\p{L}])(?:${ACTION_STEMS.join("|")})`, "iu");

function withoutAccents(text: string): string {
  return text.normalize("NFD").replace(/\p{M}+/gu, "");
}

/**
 * Whether a message is a quick one, safe to answer with a small, fast model: a short question or chat, in plain text,
 * with nothing attached, no link, no code, no one named with @, and no request to act. Everything else keeps the
 * bot's own model. The rule is deliberately narrow: when in doubt it says no.
 */
export function isQuickMessage(blocks: readonly MessageBlock[] | undefined): boolean {
  if (!blocks?.length || !blocks.every((block) => block.kind === "text")) return false;
  const text = blocks
    .map((block) => (block.kind === "text" ? block.text : ""))
    .join("\n")
    .trim();
  if (!text || text.length > QUICK_MESSAGE_MAX_CHARS) return false;
  if (text.split("\n").filter((line) => line.trim()).length > 2) return false;
  if (text.includes("```") || /https?:\/\/|www\./i.test(text)) return false;
  if (/(^|\s)[@/]\S/.test(text)) return false;
  return !ACTION_WORD.test(withoutAccents(text));
}
