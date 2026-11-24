import * as z from "zod";

export const ICP_GRIFO_PATH = "vault/icp-grifo.md";
export const MEMORY_TOPICS_PREFIX = "memory/topics/";

export const COMPANY_BUSINESS_TYPES = ["B2B", "B2C", "B2E", "B2G", "B2B2C", "C2C", "D2C"] as const;
export const CompanyBusinessTypeSchema = z.enum(COMPANY_BUSINESS_TYPES);

export const GRIFO_COMPLEXITY_LEVELS = ["simples", "media", "complexa"] as const;
export const GrifoComplexityLevelSchema = z.enum(GRIFO_COMPLEXITY_LEVELS);
export type GrifoComplexityLevel = z.infer<typeof GrifoComplexityLevelSchema>;

/** Aba "Organização Alvo" de Antes de Vender Desenhe.xlsx */
export const OrganizacaoAlvoSchema = z.object({
  numeroColaboradores: z.string().default(""),
  segmentoIndustria: z.string().default(""),
  receitaAnual: z.string().default(""),
  regiaoAtuacao: z.string().default(""),
  oQueVendem: z.string().default(""),
  paraQuemVendem: z.string().default(""),
  perfisProcessoCompra: z.string().default(""),
  outrasPessoasChave: z.string().default(""),
  budgetDisponivel: z.string().default(""),
  ferramentasUsadas: z.string().default(""),
  caracteristicasSucesso: z.string().default(""),
  doresEmpresa: z.string().default(""),
  objetivosContratacao: z.string().default(""),
  tipoEmpresa: z.string().default(""),
  observacoes: z.string().default(""),
});
export type OrganizacaoAlvo = z.infer<typeof OrganizacaoAlvoSchema>;

/** Aba "Perfil do Consumidor" de Antes de Vender Desenhe.xlsx */
export const PerfilConsumidorSchema = z.object({
  cargoFuncao: z.string().default(""),
  tamanhoTime: z.string().default(""),
  papelProcessoCompra: z.string().default(""),
  tecnologiasUsa: z.string().default(""),
  atividadesDiarias: z.string().default(""),
  objetivosMetas: z.string().default(""),
  maioresDesafios: z.string().default(""),
  metricasSucesso: z.string().default(""),
  budget: z.string().default(""),
});
export type PerfilConsumidor = z.infer<typeof PerfilConsumidorSchema>;

/** Abas "Perfil 1 - Buyer Champion", "Perfil 2 - Decisor" e "Perfil 3 - Influenciador" */
export const GrifoPersonaProfileSchema = z.object({
  cargoFuncao: z.string().default(""),
  formacaoAcademica: z.string().default(""),
  tamanhoTime: z.string().default(""),
  atividadesDiarias: z.string().default(""),
  papelProcessoCompra: z.string().default(""),
  objetivosMetas: z.string().default(""),
  maioresDesafios: z.string().default(""),
  ferramentasTecnologias: z.string().default(""),
  metricasSucesso: z.string().default(""),
  conteudosConsome: z.string().default(""),
  resultadoEsperado: z.string().default(""),
  objecoes: z.string().default(""),
  vantagensEnxerga: z.string().default(""),
});
export type GrifoPersonaProfile = z.infer<typeof GrifoPersonaProfileSchema>;

export const GRIFO_PERSONA_KEYS = ["champion", "decision_maker", "influencer"] as const;
export type GrifoPersonaKey = (typeof GRIFO_PERSONA_KEYS)[number];

/** Matriz de complexidade do produto e venda */
export const MatrizComplexidadeSchema = z.object({
  nivel: GrifoComplexityLevelSchema.default("media"),
  cicloVendaDias: z.string().default(""),
  ticketMedio: z.string().default(""),
  numeroDecisores: z.string().default(""),
  criterios: z.string().default(""),
});
export type MatrizComplexidade = z.infer<typeof MatrizComplexidadeSchema>;

/** Aba "Dor e Percepção" */
export const DorPercepcaoSchema = z.object({
  dor: z.string().default(""),
  urgencia: z.string().default(""),
  consciencia: z.string().default(""),
  gravidade: z.string().default(""),
  frequencia: z.string().default(""),
});
export type DorPercepcao = z.infer<typeof DorPercepcaoSchema>;

/** Aba "Processo de Compra" */
export const ProcessoCompraSchema = z.object({
  objecoesFrequentes: z.string().default(""),
  alternativasConsideradas: z.string().default(""),
  riscosCompra: z.string().default(""),
  recursosImplementacao: z.string().default(""),
  comparativoPreco: z.string().default(""),
});
export type ProcessoCompra = z.infer<typeof ProcessoCompraSchema>;

/** Grifo completo de construção de ICP (fonte de verdade usada por G26 descoberta e G30 sequências). */
export const IcpGrifoSchema = z.object({
  organizacaoAlvo: OrganizacaoAlvoSchema,
  perfilConsumidor: PerfilConsumidorSchema,
  personas: z.object({
    champion: GrifoPersonaProfileSchema,
    decision_maker: GrifoPersonaProfileSchema,
    influencer: GrifoPersonaProfileSchema,
  }),
  matrizComplexidade: MatrizComplexidadeSchema,
  dores: z.array(DorPercepcaoSchema).default([]),
  processoCompra: ProcessoCompraSchema,
});
export type IcpGrifo = z.infer<typeof IcpGrifoSchema>;

export function emptyGrifoPersona(): GrifoPersonaProfile {
  return GrifoPersonaProfileSchema.parse({});
}

export function emptyIcpGrifo(): IcpGrifo {
  return IcpGrifoSchema.parse({
    organizacaoAlvo: {},
    perfilConsumidor: {},
    personas: {
      champion: {},
      decision_maker: {},
      influencer: {},
    },
    matrizComplexidade: {},
    dores: [],
    processoCompra: {},
  });
}

const ORG_FIELDS: ReadonlyArray<readonly [keyof OrganizacaoAlvo, string]> = [
  ["numeroColaboradores", "Número de Colaboradores"],
  ["segmentoIndustria", "Segmento / Indústria"],
  ["receitaAnual", "Receita Anual / Faturamento"],
  ["regiaoAtuacao", "Região de Atuação"],
  ["oQueVendem", "O que vendem"],
  ["paraQuemVendem", "Para quem vendem"],
  ["perfisProcessoCompra", "Perfis no processo de compra"],
  ["outrasPessoasChave", "Outras pessoas-chave"],
  ["budgetDisponivel", "Budget disponível"],
  ["ferramentasUsadas", "Ferramentas e tecnologias"],
  ["caracteristicasSucesso", "Características de sucesso"],
  ["doresEmpresa", "Dores da empresa"],
  ["objetivosContratacao", "Objetivos da contratação"],
  ["tipoEmpresa", "Tipo de Empresa"],
  ["observacoes", "Observações"],
];

const CONSUMER_FIELDS: ReadonlyArray<readonly [keyof PerfilConsumidor, string]> = [
  ["cargoFuncao", "Cargo / Função"],
  ["tamanhoTime", "Tamanho do time"],
  ["papelProcessoCompra", "Papel no processo de compra"],
  ["tecnologiasUsa", "Tecnologias que usa"],
  ["atividadesDiarias", "Atividades diárias"],
  ["objetivosMetas", "Objetivos e metas"],
  ["maioresDesafios", "Maiores desafios"],
  ["metricasSucesso", "Métricas de sucesso"],
  ["budget", "Budget"],
];

const PERSONA_FIELDS: ReadonlyArray<readonly [keyof GrifoPersonaProfile, string]> = [
  ["cargoFuncao", "Cargo / Função"],
  ["formacaoAcademica", "Formação Acadêmica"],
  ["tamanhoTime", "Tamanho do time"],
  ["atividadesDiarias", "Atividades diárias"],
  ["papelProcessoCompra", "Papel no processo de compra"],
  ["objetivosMetas", "Objetivos e metas"],
  ["maioresDesafios", "Maiores desafios"],
  ["ferramentasTecnologias", "Ferramentas e tecnologias"],
  ["metricasSucesso", "Métricas de sucesso"],
  ["conteudosConsome", "Conteúdos que consome"],
  ["resultadoEsperado", "Resultado esperado"],
  ["objecoes", "Objeções"],
  ["vantagensEnxerga", "Vantagens percebidas"],
];

const COMPLEXITY_FIELDS: ReadonlyArray<readonly [keyof MatrizComplexidade, string]> = [
  ["nivel", "Nível de complexidade"],
  ["cicloVendaDias", "Ciclo de venda (dias)"],
  ["ticketMedio", "Ticket médio"],
  ["numeroDecisores", "Número de decisores"],
  ["criterios", "Critérios"],
];

const BUYING_FIELDS: ReadonlyArray<readonly [keyof ProcessoCompra, string]> = [
  ["objecoesFrequentes", "Objeções frequentes"],
  ["alternativasConsideradas", "Alternativas consideradas"],
  ["riscosCompra", "Riscos na compra"],
  ["recursosImplementacao", "Recursos para implementação"],
  ["comparativoPreco", "Comparativo de preço"],
];

const cleanVal = (value: string) => value.replace(/\r?\n/g, " ").trim();

function writeFields<T extends Record<string, string>>(
  fields: ReadonlyArray<readonly [keyof T, string]>,
  data: T,
): string[] {
  const lines: string[] = [];
  for (const [key, label] of fields) {
    const val = cleanVal(data[key] ?? "");
    if (val) lines.push(`- ${label}: ${val}`);
  }
  return lines;
}

/** Serializa o Grifo de ICP em Markdown legível para o workspace (`vault/icp-grifo.md`). */
export function writeIcpGrifo(grifo: IcpGrifo): string {
  const out: string[] = ["# Grifo de ICP", ""];

  out.push("## Organização Alvo", ...writeFields(ORG_FIELDS, grifo.organizacaoAlvo), "");
  out.push("## Perfil do Consumidor", ...writeFields(CONSUMER_FIELDS, grifo.perfilConsumidor), "");
  out.push(
    "## Perfil 1 - Buyer Champion",
    ...writeFields(PERSONA_FIELDS, grifo.personas.champion),
    "",
  );
  out.push(
    "## Perfil 2 - Decisor",
    ...writeFields(PERSONA_FIELDS, grifo.personas.decision_maker),
    "",
  );
  out.push(
    "## Perfil 3 - Influenciador",
    ...writeFields(PERSONA_FIELDS, grifo.personas.influencer),
    "",
  );
  out.push(
    "## Matriz de Complexidade",
    ...writeFields(COMPLEXITY_FIELDS, grifo.matrizComplexidade as Record<string, string>),
    "",
  );
  out.push("## Dores e Percepção");
  for (const item of grifo.dores) {
    const dor = cleanVal(item.dor);
    if (!dor) continue;
    const meta = [
      item.urgencia ? `urgencia=${cleanVal(item.urgencia)}` : "",
      item.consciencia ? `consciencia=${cleanVal(item.consciencia)}` : "",
      item.gravidade ? `gravidade=${cleanVal(item.gravidade)}` : "",
      item.frequencia ? `frequencia=${cleanVal(item.frequencia)}` : "",
    ]
      .filter(Boolean)
      .join(" | ");
    out.push(meta ? `- ${dor} [${meta}]` : `- ${dor}`);
  }
  out.push("");
  out.push("## Processo de Compra", ...writeFields(BUYING_FIELDS, grifo.processoCompra), "");

  return `${out.join("\n").trimEnd()}\n`;
}

function readSectionBullets(lines: string[]): Array<{ label: string; value: string; raw: string }> {
  const result: Array<{ label: string; value: string; raw: string }> = [];
  for (const line of lines) {
    const m = /^\s*-\s+(.*)$/.exec(line);
    if (!m) continue;
    const raw = (m[1] ?? "").trim();
    const colon = raw.indexOf(": ");
    if (colon > 0) {
      result.push({
        label: raw.slice(0, colon).trim().toLowerCase(),
        value: raw.slice(colon + 2).trim(),
        raw,
      });
    } else {
      result.push({ label: "", value: raw, raw });
    }
  }
  return result;
}

function applyFields<T extends Record<string, string>>(
  fields: ReadonlyArray<readonly [keyof T, string]>,
  bullets: Array<{ label: string; value: string }>,
  target: T,
) {
  const byLabel = new Map(fields.map(([k, label]) => [label.toLowerCase(), k]));
  for (const bullet of bullets) {
    const key = byLabel.get(bullet.label);
    if (key) {
      target[key] = bullet.value as T[keyof T];
    }
  }
}

/** Interpreta o Markdown de `vault/icp-grifo.md` no objeto estruturado `IcpGrifo`. */
export function parseIcpGrifo(markdown: string): IcpGrifo {
  const grifo = emptyIcpGrifo();
  if (!markdown.trim()) return grifo;

  const sections = new Map<string, string[]>();
  let current = "";
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^##\s+(.+)$/.exec(line.trim());
    if (heading) {
      current = (heading[1] ?? "").trim().toLowerCase();
      if (!sections.has(current)) sections.set(current, []);
      continue;
    }
    if (current) {
      sections.get(current)?.push(line);
    }
  }

  applyFields(
    ORG_FIELDS,
    readSectionBullets(sections.get("organização alvo") ?? []),
    grifo.organizacaoAlvo,
  );
  applyFields(
    CONSUMER_FIELDS,
    readSectionBullets(sections.get("perfil do consumidor") ?? []),
    grifo.perfilConsumidor,
  );
  applyFields(
    PERSONA_FIELDS,
    readSectionBullets(sections.get("perfil 1 - buyer champion") ?? []),
    grifo.personas.champion,
  );
  applyFields(
    PERSONA_FIELDS,
    readSectionBullets(sections.get("perfil 2 - decisor") ?? []),
    grifo.personas.decision_maker,
  );
  applyFields(
    PERSONA_FIELDS,
    readSectionBullets(sections.get("perfil 3 - influenciador") ?? []),
    grifo.personas.influencer,
  );

  const compTarget = { ...grifo.matrizComplexidade } as Record<string, string>;
  applyFields(
    COMPLEXITY_FIELDS,
    readSectionBullets(sections.get("matriz de complexidade") ?? []),
    compTarget,
  );
  const nivel = GRIFO_COMPLEXITY_LEVELS.includes(compTarget.nivel as GrifoComplexityLevel)
    ? (compTarget.nivel as GrifoComplexityLevel)
    : "media";
  grifo.matrizComplexidade = {
    nivel,
    cicloVendaDias: compTarget.cicloVendaDias ?? "",
    ticketMedio: compTarget.ticketMedio ?? "",
    numeroDecisores: compTarget.numeroDecisores ?? "",
    criterios: compTarget.criterios ?? "",
  };

  for (const bullet of readSectionBullets(sections.get("dores e percepção") ?? [])) {
    const match = /^(.*?)\s*\[([^\]]+)\]\s*$/.exec(bullet.raw);
    if (match) {
      const dor = (match[1] ?? "").trim();
      const pairs = Object.fromEntries(
        (match[2] ?? "")
          .split("|")
          .map((part) =>
            part
              .trim()
              .split("=")
              .map((s) => s.trim()),
          )
          .filter((kv): kv is [string, string] => kv.length === 2),
      );
      grifo.dores.push({
        dor,
        urgencia: pairs.urgencia ?? "",
        consciencia: pairs.consciencia ?? "",
        gravidade: pairs.gravidade ?? "",
        frequencia: pairs.frequencia ?? "",
      });
    } else if (bullet.raw) {
      grifo.dores.push({
        dor: bullet.raw,
        urgencia: "",
        consciencia: "",
        gravidade: "",
        frequencia: "",
      });
    }
  }

  applyFields(
    BUYING_FIELDS,
    readSectionBullets(sections.get("processo de compra") ?? []),
    grifo.processoCompra,
  );

  return grifo;
}

/** Whether a workspace memory document is an on-demand topic markdown file. */
export function isTopicMemoryPath(path: string): boolean {
  return path.startsWith(MEMORY_TOPICS_PREFIX) || path.startsWith("vault/");
}

/** Human-readable title derived from a topic markdown path (e.g. "memory/topics/personas-logistica.md"). */
export function topicTitleFromPath(path: string): string {
  const base = path.split("/").pop() ?? path;
  const stem = base.replace(/\.md$/i, "");
  return stem
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export interface MemoryTopicIndexEntry {
  path: string;
  title: string;
  updatedAt?: string;
}

/** Builds a lightweight index of topic markdown files (loaded on demand, never injecting all bodies at once). */
export function buildTopicIndex(
  docs: ReadonlyArray<{ path: string; updatedAt?: string }>,
): MemoryTopicIndexEntry[] {
  return docs
    .filter((doc) => isTopicMemoryPath(doc.path))
    .map((doc) => ({
      path: doc.path,
      title: topicTitleFromPath(doc.path),
      ...(doc.updatedAt ? { updatedAt: doc.updatedAt } : {}),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
}
