/**
 * The cadence rules of a workspace: short sentences every new cadence and every rewrite reads first, and that beat the
 * writer's default style. Kept as one markdown document in the vault, in two groups: how to write, and how the flow
 * runs (spacing, periods, quantities).
 */
export const CADENCE_RULES_PATH = "vault/cadence-rules.md";

export interface CadenceRules {
  /** What may and may not be written, and how. */
  writing: string[];
  /** The shape of the cadence: spacing, periods, quantities. */
  flow: string[];
}

const PREAMBLE_PT =
  "Escreva do jeito que fala. Toda cadência nova e toda reescrita leem isto antes, e uma regra daqui vence o jeito padrão do escritor.";
const PREAMBLE_EN =
  "Write the way people talk. Every new cadence and every rewrite reads this first, and a rule here beats the writer's default style.";

/** A starting point the person edits: the rules the workspace asked for, plus the usual spacing and quantities. */
export const DEFAULT_CADENCE_RULES_PT: CadenceRules = {
  writing: [
    "Sem “Quando X…” no começo",
    "Sem travessão",
    "Fale do post, não do clique",
    "E-mail de 50 a 65 palavras",
    "Assunto do e-mail com até 6 palavras",
    "WhatsApp com até 40 palavras",
    "Nota de conexão do LinkedIn com até 200 caracteres",
    "Sem link na primeira mensagem",
    "Follow-up só com fato novo",
    "Não citar concorrente pelo nome",
    "Nunca prometer dado de contato 100% correto",
    "Perfil em inglês recebe em inglês; o resto em português",
  ],
  flow: [
    "De 6 a 7 passos por cadência",
    "Intervalo de 2 a 5 dias entre mensagens",
    "Nunca duas mensagens no mesmo dia",
    "Só em dias úteis, das 8h às 18h",
    "Parar a cadência quando a pessoa responder",
    "Último passo: encerramento educado, sem pressão",
    "Esperar 30 dias antes de abordar de novo uma conta que encerrou sem resposta",
  ],
};

export const DEFAULT_CADENCE_RULES_EN: CadenceRules = {
  writing: [
    "No “When X…” openers",
    "No em dashes",
    "Talk about the post, not the click",
    "E-mail of 50 to 65 words",
    "E-mail subject of up to 6 words",
    "WhatsApp of up to 40 words",
    "LinkedIn connection note of up to 200 characters",
    "No link in the first message",
    "A follow-up only with a new fact",
    "Never name a competitor",
    "Never promise contact data is 100% correct",
    "A profile in English gets English; everyone else gets Portuguese",
  ],
  flow: [
    "6 to 7 steps per cadence",
    "2 to 5 days between messages",
    "Never two messages on the same day",
    "Business days only, 8am to 6pm",
    "Stop the cadence when the person replies",
    "Last step: a polite close, no pressure",
    "Wait 30 days before approaching an account that ended with no reply",
  ],
};

const HEADINGS = {
  pt: { title: "Regras de cadência", writing: "Escrita", flow: "Fluxo" },
  en: { title: "Cadence rules", writing: "Writing", flow: "Flow" },
} as const;

/** Reads the rules out of the document; anything before a "Fluxo" / "Flow" heading counts as writing. */
export function parseCadenceRules(content: string): CadenceRules {
  const rules: CadenceRules = { writing: [], flow: [] };
  let group: keyof CadenceRules = "writing";
  for (const raw of content.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    const heading = /^#{2,3}\s+(.+)$/.exec(line)?.[1]?.trim().toLowerCase();
    if (heading) {
      group = heading === "fluxo" || heading === "flow" ? "flow" : "writing";
      continue;
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line)?.[1]?.trim();
    if (bullet) rules[group].push(bullet);
  }
  return rules;
}

/** Writes the rules as the document the bots read. */
export function writeCadenceRules(rules: CadenceRules, locale = "pt"): string {
  const h = locale.toLowerCase().startsWith("pt") ? HEADINGS.pt : HEADINGS.en;
  const preamble = locale.toLowerCase().startsWith("pt") ? PREAMBLE_PT : PREAMBLE_EN;
  const list = (items: string[]) => items.map((item) => `- ${item.trim()}`).join("\n");
  return `# ${h.title}\n\n${preamble}\n\n## ${h.writing}\n${list(rules.writing)}\n\n## ${h.flow}\n${list(rules.flow)}\n`;
}

/** How many rules the workspace has in all. */
export function countCadenceRules(rules: CadenceRules): number {
  return rules.writing.length + rules.flow.length;
}
