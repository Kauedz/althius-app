export type AssistantId = "claude" | "chatgpt" | "grok" | "grokbot";

export const ASSISTANTS: ReadonlyArray<{
  id: AssistantId;
  name: string;
  /** Where the assistant adds connectors; Grok Bot adds them from its own chat, so it has none. */
  connectorsUrl: string | null;
  /** Whether Althius can import this assistant's exported memory and context. */
  importsMemory?: boolean;
}> = [
  // Confirmed in Anthropic's docs: Customize > Connectors at claude.ai.
  { id: "claude", name: "Claude", connectorsUrl: "https://claude.ai/customize/connectors" },
  // NOT confirmed: OpenAI's docs name the steps (Plugins, add a custom MCP server) but give no page for them,
  // so this opens ChatGPT itself.
  { id: "chatgpt", name: "ChatGPT", connectorsUrl: "https://chatgpt.com/" },
  // Confirmed in xAI's docs: grok.com/connectors, New Connector, Custom.
  // Its chat runs the same export prompt as Grok Bot, so its memory comes in the same way.
  { id: "grok", name: "Grok", connectorsUrl: "https://grok.com/connectors", importsMemory: true },
  // Grok Bot connects the Althius MCP address from its chat ("add a custom connector"), and its memory
  // export (the structured prompt in the import panel) can be brought into Althius memory.
  { id: "grokbot", name: "Grok Bot", connectorsUrl: null, importsMemory: true },
];

/** The assistant a registered client belongs to, from the name it gave when it registered. */
export function assistantOfClient(name: string): AssistantId | null {
  const lower = name.toLowerCase();
  // "Grok Bot" also contains "grok", so it is checked first.
  if (/grok[\s_-]*bot/.test(lower)) return "grokbot";
  return (
    ASSISTANTS.find((assistant) => assistant.id !== "grokbot" && lower.includes(assistant.id))
      ?.id ?? null
  );
}

/**
 * Whether another company's servers could reach this address. Assistants connect from their own servers, so an
 * address on this computer or this network works for nobody else.
 */
export function isPublicAddress(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || /\.(localhost|local|internal|lan)$/.test(host)) return false;
  if (host === "[::1]" || host === "::1") return false;
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const first = Number(v4[1]);
    const second = Number(v4[2]);
    if (first === 0 || first === 10 || first === 127) return false;
    if (first === 169 && second === 254) return false;
    if (first === 172 && second >= 16 && second <= 31) return false;
    if (first === 192 && second === 168) return false;
  }
  return true;
}
