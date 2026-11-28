import {
  DEFAULT_CADENCE_RULES_EN,
  DEFAULT_CADENCE_RULES_PT,
  writeCadenceRules,
} from "./cadence-rules.js";

export type SpaceKnowledgeDocId =
  | "icp"
  | "personas"
  | "offer"
  | "cases"
  | "objections"
  | "tone"
  | "brand"
  | "cadence";

export interface SpaceKnowledgeDocDef {
  readonly id: SpaceKnowledgeDocId;
  readonly filename: string;
  readonly vaultPath: string;
  readonly unvaultPath: string;
  readonly defaultTitle: string;
  readonly defaultTitlePt: string;
  readonly defaultDescription: string;
  readonly defaultDescriptionPt: string;
  readonly seedTemplateEn: string;
  readonly seedTemplatePt: string;
}

export const SPACE_KNOWLEDGE_DOCUMENTS: readonly SpaceKnowledgeDocDef[] = [
  {
    id: "icp",
    filename: "icp.md",
    vaultPath: "vault/icp.md",
    unvaultPath: "icp.md",
    defaultTitle: "Ideal Customer Profile (ICP)",
    defaultTitlePt: "Perfil de Cliente Ideal (ICP)",
    defaultDescription:
      "Target market, qualifying headcount and revenue, core pain points, and green/red flags.",
    defaultDescriptionPt:
      "Mercado-alvo, porte e faturamento ideais, dores centrais e critérios de qualificação.",
    seedTemplateEn: `# Ideal Customer Profile (ICP)

## Industry & Market
- What industries, niches, and business models describe your ideal accounts?
- What is their operational maturity level and current market stage?

## Company Size & Revenue
- What is the ideal team size or headcount range?
- What is the expected annual revenue or deal size?

## Geography
- Which regions, countries, or target markets are in focus?

## Core Pain Points & Buying Triggers
- What are the top 3 challenges or bottlenecks they face before working with us?
- What trigger events (hiring, new leadership, funding, expansion) create buying urgency?

## Qualification Criteria
- **Green flags (high priority):** What immediately qualifies an account?
- **Red flags (disqualification):** What characteristics immediately disqualify a prospect?
`,
    seedTemplatePt: `# Perfil de Cliente Ideal (ICP)

## Segmento e Mercado
- Qual é o setor, nicho e modelo de negócio das empresas ideais (ex.: B2B SaaS, Indústria, Serviços)?
- Qual a maturidade operacional e momento de mercado dessas empresas?

## Porte e Faturamento
- Quantos funcionários as empresas têm (faixa ideal de headcount)?
- Qual é a faixa de faturamento anual ou ticket médio esperado?

## Geografia e Localização
- Onde essas empresas estão localizadas (regiões, estados ou países prioritários)?

## Dores Centrais e Gatilhos de Compra
- Quais são as 3 maiores dores ou gargalos que elas enfrentam antes de nos contratar?
- Que eventos recentes (contratações, nova liderança, rodada de captação, expansão) indicam urgência?

## Critérios de Qualificação
- **Green flags (prioridade alta):** O que torna um lead imediatamente qualificado?
- **Red flags (desqualificação):** Quais características tornam o lead inviável?
`,
  },
  {
    id: "personas",
    filename: "personas.md",
    vaultPath: "vault/personas.md",
    unvaultPath: "personas.md",
    defaultTitle: "Buyer Personas & Stakeholders",
    defaultTitlePt: "Personas e Decisores",
    defaultDescription:
      "Economic decision makers, operational champions, KPIs, and decision criteria.",
    defaultDescriptionPt:
      "Decisores econômicos, avaliadores técnicos, métricas de sucesso e critérios de decisão.",
    seedTemplateEn: `# Buyer Personas & Stakeholders

## Economic Decision Maker
- **Typical titles:** CEO, CRO, VP of Sales, CFO.
- **Key metrics & goals:** What numbers must they deliver (pipeline, revenue, ROI)?
- **Approval criteria:** How do they weigh cost versus risk and expected return?

## Technical / Operational Champion
- **Typical titles:** Head of Sales, Sales Ops Manager, Team Lead.
- **Day-to-day frustrations:** What manual bottlenecks consume their team's time?
- **Adoption criteria:** Ease of use, implementation speed, and reliability.

## Winning Angles
- What evidence, benchmarks, or proof points eliminate hesitation?
- What internal friction points usually arise, and who will champion the initiative?
`,
    seedTemplatePt: `# Personas e Decisores

## Decisor Econômico
- **Cargos típicos:** CEO, Diretor Comercial, CFO, VP de Operações.
- **Métricas e metas:** O que essa pessoa precisa defender (receita, margem, ROI)?
- **Critérios de aprovação:** Como ela avalia o custo versus o risco e o retorno?

## Avaliador Técnico / Operacional
- **Cargos típicos:** Gerente de Vendas, Coordenador, Líder de Operações.
- **Dores do dia a dia:** Quais gargalos e processos manuais roubam o tempo do time?
- **Critérios de adoção:** Facilidade de uso, tempo de onboarding e confiabilidade.

## O Que Convence Cada Perfil
- Quais dados, comparações e garantias reduzem a hesitação de cada persona?
- Quais objeções internas costumam surgir e quem é o patrocinador interno (champion)?
`,
  },
  {
    id: "offer",
    filename: "offer.md",
    vaultPath: "vault/offer.md",
    unvaultPath: "offer.md",
    defaultTitle: "Offer & Value Proposition",
    defaultTitlePt: "Oferta e Proposta de Valor",
    defaultDescription:
      "Unique value proposition, core deliverables, competitive moats, and pricing structure.",
    defaultDescriptionPt:
      "Proposta única de valor, entregáveis principais, diferenciais e modelo de contratação.",
    seedTemplateEn: `# Offer & Value Proposition

## Unique Value Proposition (UVP)
- In one clear sentence: what do we deliver, to whom, and with what concrete outcome?

## Products, Services & Deliverables
- What are our core tiers, packages, or service offerings?
- What is included in the scope (implementation, onboarding, ongoing support)?

## Competitive Advantages
- Why do customers choose us over competitors or building an in-house workaround?
- What do we offer that is unique, faster, or significantly more effective?

## Commercial Model & Timeline
- How is the solution priced (subscription, setup fee, tiers, performance)?
- What is the expected onboarding time and time-to-first-value?
`,
    seedTemplatePt: `# Oferta e Proposta de Valor

## Proposta Única de Valor (UVP)
- Em uma frase clara e objetiva: o que entregamos, para quem e qual o resultado concreto alcançado?

## Produtos, Serviços e Entregáveis
- Quais são os principais pacotes, planos ou serviços oferecidos?
- O que está incluído no escopo da entrega (implementação, acompanhamento, suporte)?

## Diferenciais Competitivos
- Por que clientes escolhem nossa solução em vez dos concorrentes ou de fazer internamente?
- O que temos de exclusivo ou fazemos com padrão superior comprovado?

## Modelo Comercial e Prazos
- Como funciona a precificação (mensalidade, setup, percentual de sucesso, tiers)?
- Qual é o prazo médio de início e em quanto tempo os primeiros resultados aparecem?
`,
  },
  {
    id: "cases",
    filename: "cases.md",
    vaultPath: "vault/cases.md",
    unvaultPath: "cases.md",
    defaultTitle: "Case Studies & Social Proof",
    defaultTitlePt: "Cases e Provas Sociais",
    defaultDescription:
      "Client success stories, before-and-after scenarios, metrics, and reference accounts.",
    defaultDescriptionPt:
      "Histórias reais de sucesso, cenário antes/depois, métricas alcançadas e depoimentos.",
    seedTemplateEn: `# Case Studies & Social Proof

## Success Story 1
- **Client / Industry:**
- **Initial challenge:** What was the bottleneck before starting?
- **Solution delivered:** What was implemented and what was the timeframe?
- **Measurable outcomes:** Concrete numbers achieved (e.g., +X% pipeline, $Y saved).

## Success Story 2
- **Client / Industry:**
- **Initial challenge:**
- **Solution delivered:**
- **Measurable outcomes:**

## References & Testimonials
- Notable client logos and reference accounts.
- Key customer quotes highlighting tangible business impact.
`,
    seedTemplatePt: `# Cases e Provas Sociais

## Case de Sucesso 1
- **Cliente / Segmento:**
- **Desafio inicial:** Qual era a dor ou gargalo antes de iniciar?
- **Solução aplicada:** O que foi implementado e em quanto tempo?
- **Resultados mensuráveis:** Números reais alcançados (ex.: +X% em pipeline, R$ Y gerados).

## Case de Sucesso 2
- **Cliente / Segmento:**
- **Desafio inicial:**
- **Solução aplicada:**
- **Resultados mensuráveis:**

## Reconhecimentos e Depoimentos
- Clientes e marcas de referência atendidos.
- Principais frases de clientes destacando o impacto nos seus negócios.
`,
  },
  {
    id: "objections",
    filename: "objections.md",
    vaultPath: "vault/objections.md",
    unvaultPath: "objections.md",
    defaultTitle: "Objections & Responses",
    defaultTitlePt: "Objeções e Respostas",
    defaultDescription:
      "Handling common objections: price, timing, current provider, and internal bandwidth.",
    defaultDescriptionPt:
      "Respostas para objeções comuns: preço/ROI, timing, concorrente e esforço de equipe.",
    seedTemplateEn: `# Objections & Responses

## "It's too expensive" / Pricing
- How do we demonstrate concrete ROI and payback period?
- What is the cost of inaction or delaying the solution?

## "We already have a vendor" / In-house setup
- How do we highlight our strengths without attacking their current provider?
- What critical gaps or incremental value do we address?

## "We don't have the bandwidth right now"
- How do we show that implementation requires minimal effort from their team?
- What is the actual weekly time commitment required?

## "I need to discuss with leadership / partners"
- How do we equip our champion with the data and business case to advocate internally?
`,
    seedTemplatePt: `# Objeções e Respostas

## "Está caro" / Preço
- Como demonstramos o retorno sobre o investimento (ROI)?
- Qual é o custo financeiro e operacional de manter o problema sem solução?

## "Já temos outro fornecedor" / Solução interna
- Como posicionamos nossos diferenciais sem desmerecer a alternativa existente?
- Em quais pontos críticos geramos valor incremental e superior?

## "Não temos tempo ou equipe agora"
- Como provamos que a implementação exige esforço mínimo do time do cliente?
- Qual é a dedicação semanal real exigida?

## "Preciso falar com os sócios / diretoria"
- Como armamos nosso interlocutor com dados e justificativas para vender internamente?
`,
  },
  {
    id: "tone",
    filename: "tone.md",
    vaultPath: "vault/tone.md",
    unvaultPath: "tone.md",
    defaultTitle: "Tone of Voice & Positioning",
    defaultTitlePt: "Tom de Voz e Posicionamento",
    defaultDescription:
      "Brand voice, communication principles, channel guidelines, and forbidden words.",
    defaultDescriptionPt:
      "Personalidade da marca, diretrizes por canal, linguagem consultiva e termos proibidos.",
    seedTemplateEn: `# Tone of Voice & Positioning

## Brand Identity & Attitude
- **Core tone:** Consultative, confident, concise, and outcome-oriented.
- **Positioning:** Trusted advisors who deeply understand business dynamics.

## Communication Principles
- Clear, direct statements without buzzwords, fluff, or empty promises.
- Never invent artificial urgency, exaggerated claims, or unearned familiarity.

## Channel Best Practices
- **Email:** Punchy subject line, 3-5 concise paragraphs, low-friction next step.
- **WhatsApp:** Short conversational blocks, one idea at a time, open-ended question.
- **LinkedIn:** Tailored context referencing recent company events, connection requests under 300 characters.

## Recommended & Forbidden Words
- **Recommended:** Predictability, efficiency, concrete outcomes, diagnostic, streamlined.
- **Avoid:** "Revolutionary", "game changer", generic mass-pitch clichés.
`,
    seedTemplatePt: `# Tom de Voz e Posicionamento

## Identidade e Postura
- **Tom predominante:** Consultivo, seguro, direto ao ponto e focado em negócios.
- **Posicionamento:** Especialistas que entendem os desafios do cliente e geram valor real.

## Regras de Comunicação
- Frases diretas e objetivas, evitando rodeios, jargões excessivos e promessas vazias.
- Não inventar urgência artificial nem resultados irreais.

## Boas Práticas por Canal
- **E-mail:** Assunto curto e intrigante, 3 a 5 parágrafos diretos, chamada para ação clara.
- **WhatsApp:** Blocos curtos de mensagem, tom ágil e conversacional, uma pergunta aberta por vez.
- **LinkedIn:** Mensagem contextualizada ao momento da empresa, mantendo limite de 300 caracteres em notas de conexão.

## Palavras Recomendadas e a Evitar
- **Recomendadas:** Eficiência, previsibilidade, diagnóstico, resultados concretos, parceria.
- **A evitar:** "Revolucionário", "infalível", abordagens genéricas em massa.
`,
  },
  {
    id: "brand",
    filename: "brand.md",
    vaultPath: "vault/brand.md",
    unvaultPath: "brand.md",
    defaultTitle: "Brand Visual Guidelines",
    defaultTitlePt: "Identidade Visual da Marca",
    defaultDescription:
      "Brand palette hex codes, typography, logo usage, and social/slide layout rules.",
    defaultDescriptionPt:
      "Cores principais da marca, tipografia, regras de logo e layout para posts e carrosséis.",
    seedTemplateEn: `# Brand Visual Guidelines

## Colors
- **Background:** #111111
- **Foreground:** #FAFAFA
- **Accent:** #A3A3A3

## Typography
- Clean geometric sans-serif headings with generous whitespace and short lines.

## Social & Carousel Layout
- 4:5 portrait (1080x1350) for Instagram carousels; keep one core idea per slide.
- Reserve generous margins and never overcrowd slides with body walls of text.
`,
    seedTemplatePt: `# Identidade Visual da Marca

## Cores
- **Fundo:** #111111
- **Texto principal:** #FAFAFA
- **Destaque:** #A3A3A3

## Tipografia
- Títulos diretos em sans-serif limpa, contraste alto e respiro amplo.

## Posts e Carrosséis
- Formato retrato 4:5 (1080x1350) para Instagram; uma ideia central por slide.
- Manter margens amplas e texto enxuto, sem poluição visual.
`,
  },
  {
    id: "cadence",
    filename: "cadence-rules.md",
    vaultPath: "vault/cadence-rules.md",
    unvaultPath: "cadence-rules.md",
    defaultTitle: "Cadence rules",
    defaultTitlePt: "Regras de cadência",
    defaultDescription:
      "How messages are written and how a cadence runs: what to say and not say, spacing, periods and quantities.",
    defaultDescriptionPt:
      "Como as mensagens são escritas e como a cadência corre: o que dizer e não dizer, espaçamentos, períodos e quantidades.",
    seedTemplateEn: writeCadenceRules(DEFAULT_CADENCE_RULES_EN, "en"),
    seedTemplatePt: writeCadenceRules(DEFAULT_CADENCE_RULES_PT, "pt"),
  },
] as const;

/** Checks whether a document path is one of the 6 foundational knowledge base documents. */
export function isSpaceKnowledgePath(path: string): boolean {
  const normalized = path.startsWith("vault/") ? path.slice("vault/".length) : path;
  return SPACE_KNOWLEDGE_DOCUMENTS.some((doc) => doc.filename === normalized);
}

/** Finds the definition for a foundational space knowledge document by path. */
export function findSpaceKnowledgeDef(path: string): SpaceKnowledgeDocDef | undefined {
  const normalized = path.startsWith("vault/") ? path.slice("vault/".length) : path;
  return SPACE_KNOWLEDGE_DOCUMENTS.find((doc) => doc.filename === normalized);
}

/** Returns the appropriate seed template for a knowledge document based on locale. */
export function getSpaceKnowledgeSeed(def: SpaceKnowledgeDocDef, locale?: string): string {
  if (locale?.toLowerCase().startsWith("pt")) {
    return def.seedTemplatePt;
  }
  return def.seedTemplateEn;
}

const PROPOSAL_PREFIX = "proposals/";

/** Path where a bot stores a pending knowledge-base update for user approval. */
export function knowledgeProposalPath(def: SpaceKnowledgeDocDef): string {
  return `${PROPOSAL_PREFIX}${def.filename}`;
}

export function isKnowledgeProposalPath(path: string): boolean {
  if (!path.startsWith(PROPOSAL_PREFIX)) return false;
  const filename = path.slice(PROPOSAL_PREFIX.length);
  return SPACE_KNOWLEDGE_DOCUMENTS.some((doc) => doc.filename === filename);
}

export function findKnowledgeProposalDef(path: string): SpaceKnowledgeDocDef | undefined {
  if (!path.startsWith(PROPOSAL_PREFIX)) return undefined;
  const filename = path.slice(PROPOSAL_PREFIX.length);
  return SPACE_KNOWLEDGE_DOCUMENTS.find((doc) => doc.filename === filename);
}

export const SPACE_KNOWLEDGE_UNVAULT_PATHS: readonly string[] = SPACE_KNOWLEDGE_DOCUMENTS.map(
  (doc) => doc.unvaultPath,
);

/**
 * Whether a user-scoped memory path is shared across all members and bots of the space
 * (vault documents, foundational knowledge base documents, and pending knowledge proposals).
 */
export function isSpaceSharedMemoryPath(path: string): boolean {
  return (
    path.startsWith("vault/") ||
    path.startsWith("proposals/") ||
    isSpaceKnowledgePath(path) ||
    isKnowledgeProposalPath(path)
  );
}

/**
 * Whether a space member with the given role can edit or delete a memory document path.
 * Owners and admins manage all vault and knowledge documents; members can edit case studies
 * (`cases.md` / `vault/cases.md` / `proposals/cases.md`) and their own personal non-vault notes.
 */
export function canEditSpaceMemoryPath(
  path: string,
  role: "owner" | "admin" | "member" | "viewer",
): boolean {
  // Dono, admin and Editor edit the shared memory (ICP, Personas, Empresa); a Leitor only reads.
  if (role === "owner" || role === "admin" || role === "member") return true;
  if (role === "viewer") return false;
  const knowledgeDef = findSpaceKnowledgeDef(path) ?? findKnowledgeProposalDef(path);
  if (knowledgeDef?.id === "cases") return true;
  if (isSpaceSharedMemoryPath(path)) return false;
  return true;
}

const PROPOSAL_MARKER = "<!-- althius-knowledge-proposal\n";

export function encodeKnowledgeProposal(input: { reason: string; content: string }): string {
  const reason = input.reason.trim().replace(/\r\n/g, "\n");
  const content = input.content.replace(/\r\n/g, "\n");
  return `${PROPOSAL_MARKER}reason: ${reason.replace(/\n/g, " ")}\n-->\n${content}`;
}

export function decodeKnowledgeProposal(raw: string): { reason: string; content: string } {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("<!-- althius-knowledge-proposal")) {
    return { reason: "", content: normalized };
  }
  const end = normalized.indexOf("-->");
  if (end < 0) return { reason: "", content: normalized };
  const header = normalized.slice(0, end);
  const reasonMatch = /reason:\s*(.*)/.exec(header);
  const reason = (reasonMatch?.[1] ?? "").trim();
  const content = normalized.slice(end + 3).replace(/^\n/, "");
  return { reason, content };
}
