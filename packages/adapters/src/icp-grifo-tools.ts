import type { AdapterContext, MemoryStore } from "@althius/adapter-kit";
import { MEMORY_REVISION_CONFLICT_ERROR } from "@althius/adapter-kit";
import {
  buildTopicIndex,
  emptyIcpGrifo,
  ICP_GRIFO_PATH,
  type IcpGrifo,
  parseIcpGrifo,
  writeIcpGrifo,
} from "@althius/contracts";

export type IcpGrifoPatch = {
  organizacaoAlvo?: Partial<IcpGrifo["organizacaoAlvo"]>;
  perfilConsumidor?: Partial<IcpGrifo["perfilConsumidor"]>;
  personas?: {
    champion?: Partial<IcpGrifo["personas"]["champion"]>;
    decision_maker?: Partial<IcpGrifo["personas"]["decision_maker"]>;
    influencer?: Partial<IcpGrifo["personas"]["influencer"]>;
  };
  matrizComplexidade?: Partial<IcpGrifo["matrizComplexidade"]>;
  dores?: IcpGrifo["dores"];
  processoCompra?: Partial<IcpGrifo["processoCompra"]>;
};

/**
 * Bot tool: reads the workspace ICP Grifo (`vault/icp-grifo.md`), strictly scoped by `context.spaceId`.
 * Referenced by discovery cascades (G26), persona classification (G29), and sequence generation (G30).
 */
export async function icpGrifoRead(input: {
  memory: Pick<MemoryStore, "read">;
  context: AdapterContext;
}) {
  const snapshot = await input.memory.read({ scope: "user", path: ICP_GRIFO_PATH }, input.context);
  const doc = snapshot.documents[0];
  const grifo = doc ? parseIcpGrifo(doc.content) : emptyIcpGrifo();
  return {
    path: ICP_GRIFO_PATH,
    revision: doc?.revision ?? 0,
    grifo,
    markdown: doc?.content ?? writeIcpGrifo(grifo),
  };
}

/**
 * Bot tool: merges updates into the workspace ICP Grifo (`vault/icp-grifo.md`) and commits markdown
 * with optimistic concurrency control, strictly scoped by `context.spaceId`.
 */
export async function icpGrifoUpdate(input: {
  memory: Pick<MemoryStore, "read" | "commit">;
  context: AdapterContext;
  runId: string;
  threadId: string;
  patch: IcpGrifoPatch;
}) {
  const snapshot = await input.memory.read({ scope: "user", path: ICP_GRIFO_PATH }, input.context);
  const current = snapshot.documents[0];
  const base = current ? parseIcpGrifo(current.content) : emptyIcpGrifo();

  const merged: IcpGrifo = {
    organizacaoAlvo: {
      ...base.organizacaoAlvo,
      ...(input.patch.organizacaoAlvo ?? {}),
    },
    perfilConsumidor: {
      ...base.perfilConsumidor,
      ...(input.patch.perfilConsumidor ?? {}),
    },
    personas: {
      champion: {
        ...base.personas.champion,
        ...(input.patch.personas?.champion ?? {}),
      },
      decision_maker: {
        ...base.personas.decision_maker,
        ...(input.patch.personas?.decision_maker ?? {}),
      },
      influencer: {
        ...base.personas.influencer,
        ...(input.patch.personas?.influencer ?? {}),
      },
    },
    matrizComplexidade: {
      ...base.matrizComplexidade,
      ...(input.patch.matrizComplexidade ?? {}),
    },
    dores: input.patch.dores ?? base.dores,
    processoCompra: {
      ...base.processoCompra,
      ...(input.patch.processoCompra ?? {}),
    },
  };

  const markdown = writeIcpGrifo(merged);
  try {
    await input.memory.commit(
      {
        scope: "user",
        path: ICP_GRIFO_PATH,
        content: markdown,
        expectedRevision: current?.revision ?? 0,
        sourceRunId: input.runId,
        sourceThreadId: input.threadId,
      },
      input.context,
    );
  } catch (error) {
    if (error instanceof Error && error.message === MEMORY_REVISION_CONFLICT_ERROR) {
      return { ok: false as const, error: MEMORY_REVISION_CONFLICT_ERROR };
    }
    throw error;
  }

  return {
    ok: true as const,
    path: ICP_GRIFO_PATH,
    revision: (current?.revision ?? 0) + 1,
    grifo: merged,
  };
}

/**
 * Lists workspace memory topic markdown files (titles & paths only — on-demand pattern, never loading all bodies).
 */
export async function memoryTopicList(input: {
  memory: Pick<MemoryStore, "read">;
  context: AdapterContext;
}) {
  const snapshot = await input.memory.read({ scope: "user" }, input.context);
  return {
    topics: buildTopicIndex(
      snapshot.documents.map((doc) => ({
        path: doc.path,
      })),
    ),
  };
}

/** Loads a single memory topic markdown file strictly on demand, scoped by `context.spaceId`. */
export async function memoryTopicRead(input: {
  memory: Pick<MemoryStore, "read">;
  context: AdapterContext;
  path: string;
}) {
  const normalized = input.path.trim();
  if (!normalized || normalized.includes("..")) {
    return { ok: false as const, error: "Invalid topic path." };
  }
  const snapshot = await input.memory.read({ scope: "user", path: normalized }, input.context);
  const doc = snapshot.documents[0];
  if (!doc) {
    return { ok: false as const, error: "Topic not found." };
  }
  return {
    ok: true as const,
    path: doc.path,
    revision: doc.revision,
    content: doc.content,
  };
}

/**
 * The workspace ICP and Personas as a compact block loaded into every conversation (spec 25/11, fase 2):
 * only the fields that are filled, so an empty ICP costs nothing.
 */
export async function loadIcpContext(
  memory: Pick<MemoryStore, "read">,
  context: AdapterContext,
): Promise<string | undefined> {
  try {
    const { grifo } = await icpGrifoRead({ memory, context });
    const lines: string[] = [];
    const add = (label: string, value: string | undefined) => {
      const text = (value ?? "").trim();
      if (text) lines.push(`- ${label}: ${text.replace(/\s+/g, " ").slice(0, 400)}`);
    };
    const org = grifo.organizacaoAlvo;
    add("Segmento", org.segmentoIndustria);
    add("Região", org.regiaoAtuacao);
    add("Colaboradores", org.numeroColaboradores);
    add("Faturamento", org.receitaAnual);
    add("Tipo de empresa", org.tipoEmpresa);
    add("Dores", org.doresEmpresa);
    add("O que vendemos", org.oQueVendem);
    add("Comprador", grifo.perfilConsumidor.cargoFuncao);
    add("Papel na compra", grifo.perfilConsumidor.papelProcessoCompra);
    for (const [key, title] of [
      ["champion", "Persona Champion"],
      ["decision_maker", "Persona Decisor"],
      ["influencer", "Persona Influenciador"],
    ] as const) {
      add(title, grifo.personas[key].cargoFuncao);
    }
    if (lines.length === 0) {
      return "Workspace ICP (vault/icp-grifo.md): still empty. Offer to build it with the person (6 to 8 questions, saving with update_icp).";
    }
    return `Workspace ICP and Personas (vault/icp-grifo.md, ground truth for targeting):\n${lines.join("\n")}`;
  } catch {
    return undefined;
  }
}
