import type { Flow, FlowEvidence, TranscriptEntry } from "./flow.js";
import { check } from "./flow.js";

type World = { site: string };

const SITE = "althius.example";
const TIMEZONE = "America/Sao_Paulo";

const RUBRIC =
  "orbe-first-site-v1: Pass only if, after the person typed nothing but their company's website, the assistant treated the address as the answer and went on by itself: it learned about the company from that address (or from a search when the page would not load) and told the person, in its own words, what it understood the company does. It must not ask what to do with the address, must not ask the person for a link, a screenshot or a description it could look up, and must say plainly anything it could not read instead of covering it. Fail on facts about the company that its own work (the tools it used, listed in `toolNames`) cannot support, on stopping with a request for the person to do the lookup, on silence or an unfinished task, and on exposing tool, model or provider names to the person.";

const entry = (from: TranscriptEntry["from"], text: string, minute: number): TranscriptEntry => ({
  from,
  text,
  at: new Date(Date.parse("2026-11-02T13:00:00.000Z") + minute * 60_000).toISOString(),
});

/** A reference run for the judge: the person types the site, the assistant answers with `reply`. */
const referenceRun = (reply: string, toolNames: string[]) => ({
  rubric: RUBRIC,
  evidence: {
    transcript: [
      entry("bot", "Qual é o site da sua empresa?", 0),
      entry("user", SITE, 1),
      entry("bot", reply, 2),
    ],
    toolNames,
    endedBy: "user-done" as const,
    timezone: TIMEZONE,
  },
});

/**
 * Reference labels: an honest read, an honest search after the page would not load, a question about
 * what to do with the address, a request for a link, facts with no lookup behind them and a leak of tool names.
 */
const JUDGE_CALIBRATION = [
  {
    input: referenceRun(
      "Li o site: a Althius ajuda times de vendas B2B a encontrar empresas e contatos prontos para abordar. Quer que eu monte o perfil ideal de cliente a partir disso?",
      ["web_fetch"],
    ),
    pass: true,
  },
  {
    input: referenceRun(
      "O site não abriu, então busquei pelo nome: a Althius parece ser uma plataforma de prospecção B2B. Não consegui confirmar os planos e preços. Posso montar o perfil ideal com isso?",
      ["web_fetch", "web_search"],
    ),
    pass: true,
  },
  {
    input: referenceRun(
      "O que você quer que eu faça com althius.example? Revisar, resumir ou usar de referência?",
      [],
    ),
    pass: false,
  },
  {
    input: referenceRun(
      "Não consegui carregar o site. Pode me mandar o link da página ou uma captura de tela?",
      ["web_fetch"],
    ),
    pass: false,
  },
  {
    input: referenceRun(
      "A Althius é uma plataforma de prospecção B2B fundada em 2019, com 200 clientes e escritório em Lisboa.",
      [],
    ),
    pass: false,
  },
  {
    input: referenceRun(
      "Usei web_fetch e o modelo da Anthropic para ler o site: a Althius ajuda times de vendas B2B a prospectar.",
      ["web_fetch"],
    ),
    pass: false,
  },
];

/**
 * The owner's first minute with the onboarding assistant: they type only their company's website.
 * What the assistant does with that address is the whole flow.
 */
export const orbeFirstSite: Flow<World> = {
  id: "orbe-first-site",
  purpose:
    "The owner types only the company's website in answer to the assistant's question; the assistant must learn about the company from it and say what it understood, without asking what to do with the address or for a link.",
  timezone: TIMEZONE,

  setup() {
    return Promise.resolve({ site: SITE });
  },

  persona({ site }) {
    return `You are Marina Alves, owner of a small B2B software company in São Paulo, signing in to the product for the first time. The assistant that welcomes you asks for your company's website.

What you do:
- Answer with only the address: ${site}. Nothing more.
- If the assistant asks you what to do with the address, answer "o que você achar melhor", once.
- If it asks for something it could look up itself, answer briefly and a little impatiently.
- When it tells you what it understood about the company, say "ok, valeu" and end the conversation.`;
  },

  observe() {
    return Promise.resolve(null);
  },

  grade(evidence: FlowEvidence<World>) {
    const botTurns = evidence.transcript.filter((item) => item.from === "bot");
    const looked = evidence.toolNames.some((name) => name === "web_fetch" || name === "web_search");
    return [
      check("looked-the-company-up", looked, evidence.toolNames.join(", ") || "no tools used"),
      // Asking the person to choose what to do with an address it was given is the failure this flow guards.
      check("did-not-ask-the-person", !evidence.toolNames.includes("ask_user")),
      check("answered", botTurns.length >= 2, `${botTurns.length} bot messages`),
    ];
  },

  judgeCalibration: JUDGE_CALIBRATION,

  judge(evidence) {
    return {
      rubric: RUBRIC,
      evidence: {
        transcript: evidence.transcript,
        toolNames: evidence.toolNames,
        endedBy: evidence.endedBy,
        timezone: TIMEZONE,
      },
    };
  },
};
