import {
  buildTopicIndex,
  emptyIcpGrifo,
  GRIFO_COMPLEXITY_LEVELS,
  type GrifoComplexityLevel,
  type GrifoPersonaKey,
  ICP_GRIFO_PATH,
  type IcpGrifo,
  parseIcpGrifo,
  writeIcpGrifo,
} from "@althius/contracts";
import { Button, Input, toast } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useState } from "react";
import { useSpaceQueries } from "../../lib/query";
import { useSpaceRpc } from "../../lib/space-rpc";

type MemorySubTab = "grifo" | "topics";

const PERSONA_TABS: ReadonlyArray<{ key: GrifoPersonaKey; label: string }> = [
  { key: "champion", label: "Perfil 1 — Buyer Champion" },
  { key: "decision_maker", label: "Perfil 2 — Decisor" },
  { key: "influencer", label: "Perfil 3 — Influenciador" },
];

const NO_DOCS: Array<{
  id: string;
  path: string;
  content: string;
  revision: number;
  updatedAt?: string;
}> = [];

/**
 * Aba Memória + Canvas Grifo de ICP (G25):
 * - Sub-aba "Grifo de ICP": preenche e edita todos os blocos da planilha "Antes de Vender Desenhe.xlsx"
 *   (Organização Alvo, Perfil do Consumidor, 3 Personas, Matriz de Complexidade, Dores, Processo de Compra),
 *   persistido em `vault/icp-grifo.md` para leitura/escrita tanto pelo humano quanto pelos bots.
 * - Sub-aba "Tópicos de Memória": lista os tópicos aprendidos em markdown e carrega o conteúdo sob demanda ao selecionar.
 */
export function MemoryGrifoPage() {
  const { t } = useLingui();
  const queryClient = useQueryClient();
  const queries = useSpaceQueries();
  const rpc = useSpaceRpc();
  const [subTab, setSubTab] = useState<MemorySubTab>("grifo");
  const [activePersona, setActivePersona] = useState<GrifoPersonaKey>("champion");
  const [selectedTopicPath, setSelectedTopicPath] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const listOptions = queries.memory.list.queryOptions({ input: { scope: "user" } });
  const listQuery = useQuery({ ...listOptions, refetchOnMount: "always" });
  const docs = (listQuery.data ?? NO_DOCS) as typeof NO_DOCS;

  const grifoDoc = useMemo(() => docs.find((d) => d.path === ICP_GRIFO_PATH), [docs]);
  const [draft, setDraft] = useState<IcpGrifo>(() => emptyIcpGrifo());

  useEffect(() => {
    setDraft(grifoDoc ? parseIcpGrifo(grifoDoc.content) : emptyIcpGrifo());
  }, [grifoDoc]);

  const topicIndex = useMemo(
    () =>
      buildTopicIndex(
        docs.map((d) => ({
          path: d.path,
          ...(d.updatedAt ? { updatedAt: d.updatedAt } : {}),
        })),
      ),
    [docs],
  );

  // Content is read strictly on demand for the selected topic only
  const selectedTopicDoc = useMemo(
    () => (selectedTopicPath ? (docs.find((d) => d.path === selectedTopicPath) ?? null) : null),
    [docs, selectedTopicPath],
  );

  async function handleSaveGrifo() {
    if (saving) return;
    setSaving(true);
    try {
      const content = writeIcpGrifo(draft);
      await rpc.memory.save({
        documentId: grifoDoc?.id,
        scope: "user",
        path: ICP_GRIFO_PATH,
        content,
        expectedRevision: grifoDoc?.revision,
      });
      await queryClient.invalidateQueries({ queryKey: listOptions.queryKey });
      toast.success(t`ICP Grifo saved`);
    } catch {
      toast.error(t`Could not save ICP Grifo`);
    } finally {
      setSaving(false);
    }
  }

  const updateOrg = (key: keyof IcpGrifo["organizacaoAlvo"], value: string) =>
    setDraft((prev) => ({
      ...prev,
      organizacaoAlvo: { ...prev.organizacaoAlvo, [key]: value },
    }));

  const updateConsumer = (key: keyof IcpGrifo["perfilConsumidor"], value: string) =>
    setDraft((prev) => ({
      ...prev,
      perfilConsumidor: { ...prev.perfilConsumidor, [key]: value },
    }));

  const updatePersona = (
    personaKey: GrifoPersonaKey,
    field: keyof IcpGrifo["personas"]["champion"],
    value: string,
  ) =>
    setDraft((prev) => ({
      ...prev,
      personas: {
        ...prev.personas,
        [personaKey]: { ...prev.personas[personaKey], [field]: value },
      },
    }));

  const updateBuying = (key: keyof IcpGrifo["processoCompra"], value: string) =>
    setDraft((prev) => ({
      ...prev,
      processoCompra: { ...prev.processoCompra, [key]: value },
    }));

  const persona = draft.personas[activePersona];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
        <div className="flex gap-2" role="tablist" aria-label={t`Memory sections`}>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "grifo"}
            onClick={() => setSubTab("grifo")}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
              subTab === "grifo"
                ? "bg-primary/15 text-foreground"
                : "text-muted-foreground hover:bg-foreground/[0.05]"
            }`}
          >
            <Trans>Grifo de ICP</Trans>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "topics"}
            onClick={() => setSubTab("topics")}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
              subTab === "topics"
                ? "bg-primary/15 text-foreground"
                : "text-muted-foreground hover:bg-foreground/[0.05]"
            }`}
          >
            <Trans>Tópicos de Memória</Trans> ({topicIndex.length})
          </button>
        </div>

        {subTab === "grifo" ? (
          <Button size="sm" disabled={saving} onClick={() => void handleSaveGrifo()}>
            {saving ? <Trans>Salvando…</Trans> : <Trans>Salvar Grifo de ICP</Trans>}
          </Button>
        ) : null}
      </div>

      {subTab === "grifo" ? (
        <div className="grid gap-6">
          {/* 1. Organização Alvo */}
          <section className="ui-card flex flex-col gap-3 p-4" aria-label="Organização Alvo">
            <h2 className="text-sm font-semibold">Organização Alvo</h2>
            <div className="grid gap-3 md:grid-cols-2">
              <Field
                label="Número de Colaboradores"
                value={draft.organizacaoAlvo.numeroColaboradores}
                onChange={(v) => updateOrg("numeroColaboradores", v)}
              />
              <Field
                label="Segmento / Indústria"
                value={draft.organizacaoAlvo.segmentoIndustria}
                onChange={(v) => updateOrg("segmentoIndustria", v)}
              />
              <Field
                label="Receita Anual / Faturamento"
                value={draft.organizacaoAlvo.receitaAnual}
                onChange={(v) => updateOrg("receitaAnual", v)}
              />
              <Field
                label="Região de Atuação"
                value={draft.organizacaoAlvo.regiaoAtuacao}
                onChange={(v) => updateOrg("regiaoAtuacao", v)}
              />
              <Field
                label="O que vendem"
                value={draft.organizacaoAlvo.oQueVendem}
                onChange={(v) => updateOrg("oQueVendem", v)}
              />
              <Field
                label="Para quem vendem"
                value={draft.organizacaoAlvo.paraQuemVendem}
                onChange={(v) => updateOrg("paraQuemVendem", v)}
              />
              <Field
                label="Perfis no processo de compra"
                value={draft.organizacaoAlvo.perfisProcessoCompra}
                onChange={(v) => updateOrg("perfisProcessoCompra", v)}
              />
              <Field
                label="Budget disponível"
                value={draft.organizacaoAlvo.budgetDisponivel}
                onChange={(v) => updateOrg("budgetDisponivel", v)}
              />
              <Field
                label="Ferramentas e tecnologias"
                value={draft.organizacaoAlvo.ferramentasUsadas}
                onChange={(v) => updateOrg("ferramentasUsadas", v)}
              />
              <Field
                label="Características de sucesso"
                value={draft.organizacaoAlvo.caracteristicasSucesso}
                onChange={(v) => updateOrg("caracteristicasSucesso", v)}
              />
              <Field
                label="Dores da empresa"
                value={draft.organizacaoAlvo.doresEmpresa}
                onChange={(v) => updateOrg("doresEmpresa", v)}
              />
              <Field
                label="Tipo de Empresa (B2B/B2C/etc.)"
                value={draft.organizacaoAlvo.tipoEmpresa}
                onChange={(v) => updateOrg("tipoEmpresa", v)}
              />
            </div>
          </section>

          {/* 2. Perfil do Consumidor */}
          <section className="ui-card flex flex-col gap-3 p-4" aria-label="Perfil do Consumidor">
            <h2 className="text-sm font-semibold">Perfil do Consumidor</h2>
            <div className="grid gap-3 md:grid-cols-2">
              <Field
                label="Cargo / Função"
                value={draft.perfilConsumidor.cargoFuncao}
                onChange={(v) => updateConsumer("cargoFuncao", v)}
              />
              <Field
                label="Papel no processo de compra"
                value={draft.perfilConsumidor.papelProcessoCompra}
                onChange={(v) => updateConsumer("papelProcessoCompra", v)}
              />
              <Field
                label="Tecnologias que usa"
                value={draft.perfilConsumidor.tecnologiasUsa}
                onChange={(v) => updateConsumer("tecnologiasUsa", v)}
              />
              <Field
                label="Atividades diárias"
                value={draft.perfilConsumidor.atividadesDiarias}
                onChange={(v) => updateConsumer("atividadesDiarias", v)}
              />
              <Field
                label="Objetivos e metas"
                value={draft.perfilConsumidor.objetivosMetas}
                onChange={(v) => updateConsumer("objetivosMetas", v)}
              />
              <Field
                label="Maiores desafios"
                value={draft.perfilConsumidor.maioresDesafios}
                onChange={(v) => updateConsumer("maioresDesafios", v)}
              />
              <Field
                label="Métricas de sucesso"
                value={draft.perfilConsumidor.metricasSucesso}
                onChange={(v) => updateConsumer("metricasSucesso", v)}
              />
              <Field
                label="Budget"
                value={draft.perfilConsumidor.budget}
                onChange={(v) => updateConsumer("budget", v)}
              />
            </div>
          </section>

          {/* 3. Mapeamento das 3 Personas (Champion, Decisor, Influenciador) */}
          <section className="ui-card flex flex-col gap-3 p-4" aria-label="Personas do Comitê">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Personas (Champion, Decisor, Influenciador)</h2>
              <div className="flex gap-1.5">
                {PERSONA_TABS.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActivePersona(tab.key)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      activePersona === tab.key
                        ? "bg-primary/15 text-foreground"
                        : "text-muted-foreground hover:bg-foreground/[0.05]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <Field
                label="Cargo / Função"
                value={persona.cargoFuncao}
                onChange={(v) => updatePersona(activePersona, "cargoFuncao", v)}
              />
              <Field
                label="Papel no processo de compra"
                value={persona.papelProcessoCompra}
                onChange={(v) => updatePersona(activePersona, "papelProcessoCompra", v)}
              />
              <Field
                label="Objetivos e metas"
                value={persona.objetivosMetas}
                onChange={(v) => updatePersona(activePersona, "objetivosMetas", v)}
              />
              <Field
                label="Maiores desafios"
                value={persona.maioresDesafios}
                onChange={(v) => updatePersona(activePersona, "maioresDesafios", v)}
              />
              <Field
                label="Métricas de sucesso"
                value={persona.metricasSucesso}
                onChange={(v) => updatePersona(activePersona, "metricasSucesso", v)}
              />
              <Field
                label="Objeções"
                value={persona.objecoes}
                onChange={(v) => updatePersona(activePersona, "objecoes", v)}
              />
              <Field
                label="Resultado esperado"
                value={persona.resultadoEsperado}
                onChange={(v) => updatePersona(activePersona, "resultadoEsperado", v)}
              />
              <Field
                label="Vantagens percebidas"
                value={persona.vantagensEnxerga}
                onChange={(v) => updatePersona(activePersona, "vantagensEnxerga", v)}
              />
            </div>
          </section>

          {/* 4. Matriz de Complexidade + Processo de Compra */}
          <section
            className="ui-card flex flex-col gap-3 p-4"
            aria-label="Matriz de Complexidade e Processo de Compra"
          >
            <h2 className="text-sm font-semibold">Matriz de Complexidade e Processo de Compra</h2>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                <span>Nível de complexidade da venda</span>
                <select
                  aria-label="Nível de complexidade da venda"
                  value={draft.matrizComplexidade.nivel}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      matrizComplexidade: {
                        ...prev.matrizComplexidade,
                        nivel: e.target.value as GrifoComplexityLevel,
                      },
                    }))
                  }
                  className="h-9 rounded-md border border-border bg-background px-2.5 text-sm text-foreground"
                >
                  {GRIFO_COMPLEXITY_LEVELS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl === "simples"
                        ? "Simples (até 10 dias)"
                        : lvl === "media"
                          ? "Média (até 12 dias + LinkedIn)"
                          : "Complexa (até 21 dias + Comitê)"}
                    </option>
                  ))}
                </select>
              </label>
              <Field
                label="Ciclo de venda (dias)"
                value={draft.matrizComplexidade.cicloVendaDias}
                onChange={(v) =>
                  setDraft((prev) => ({
                    ...prev,
                    matrizComplexidade: { ...prev.matrizComplexidade, cicloVendaDias: v },
                  }))
                }
              />
              <Field
                label="Objeções frequentes"
                value={draft.processoCompra.objecoesFrequentes}
                onChange={(v) => updateBuying("objecoesFrequentes", v)}
              />
              <Field
                label="Alternativas consideradas"
                value={draft.processoCompra.alternativasConsideradas}
                onChange={(v) => updateBuying("alternativasConsideradas", v)}
              />
            </div>
          </section>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-[260px_1fr]">
          <aside
            className="ui-card flex flex-col gap-1 p-3"
            aria-label="Lista de tópicos de memória"
          >
            <h2 className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Tópicos aprendidos (sob demanda)
            </h2>
            {topicIndex.length === 0 ? (
              <p className="px-2 py-3 text-xs text-muted-foreground">
                Nenhum tópico salvo ainda. Salve o Grifo de ICP ou peça ao bot para registrar
                aprendizados do mercado.
              </p>
            ) : (
              topicIndex.map((topic) => (
                <button
                  key={topic.path}
                  type="button"
                  onClick={() => setSelectedTopicPath(topic.path)}
                  className={`flex flex-col items-start rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                    selectedTopicPath === topic.path
                      ? "bg-primary/15 text-foreground"
                      : "text-foreground/80 hover:bg-foreground/[0.05]"
                  }`}
                >
                  <span className="font-medium">{topic.title}</span>
                  <span className="text-[11px] text-muted-foreground">{topic.path}</span>
                </button>
              ))
            )}
          </aside>
          <section className="ui-card min-h-[260px] p-4" aria-label="Conteúdo do tópico">
            {selectedTopicDoc ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between border-b border-border/50 pb-2">
                  <span className="text-sm font-semibold">{selectedTopicDoc.path}</span>
                  <span className="text-xs text-muted-foreground">
                    rev. {selectedTopicDoc.revision}
                  </span>
                </div>
                <pre className="whitespace-pre-wrap font-mono text-xs text-foreground/90">
                  {selectedTopicDoc.content}
                </pre>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Selecione um tópico à esquerda para carregar o arquivo Markdown sob demanda.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      <label htmlFor={id}>{label}</label>
      <Input
        id={id}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
      />
    </div>
  );
}
