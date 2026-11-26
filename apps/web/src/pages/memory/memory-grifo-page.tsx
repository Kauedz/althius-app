import { emptyIcpGrifo, ICP_GRIFO_PATH, parseIcpGrifo } from "@althius/contracts";
import { Button, Input, toast } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSpaceQueries } from "../../lib/query";
import { useSpaceRpc } from "../../lib/space-rpc";
import { CompanyGraphSection, findPrimaryBotId } from "../company-graph";
import { SpaceKnowledgeSection, SpaceMemorySection } from "../KnowledgeSection";
import { IcpTab, PersonasTab } from "./memory-icp-tabs";

/** Abas da Memória (spec 25/11): Empresa, ICP, Personas, Anotações compartilhadas e Arquivos. */
type MemorySubTab = "graph" | "icp" | "personas" | "memory" | "files";

const NO_DOCS: Array<{
  id: string;
  path: string;
  content: string;
  revision: number;
  updatedAt?: string;
}> = [];

/**
 * Builds the guided "Grill me" prompt so Orbe researches the user's website and interviews them
 * step-by-step to populate the real workspace Company Graph (`vault/company.md`) and
 * workspace memory (`MEMORY.md` / `vault/icp-grifo.md`).
 */
export function buildGrillMePrompt(website: string): string {
  const trimmed = website.trim();
  if (trimmed) {
    return (
      `Quero desenhar e atualizar o grafo da minha empresa e o ICP junto com você (estilo Grill me). ` +
      `Nosso site é ${trimmed}. ` +
      `Pesquise o site primeiro, traga um resumo do que entendeu e me faça perguntas curtas e objetivas, uma por vez, ` +
      `para definirmos Organização Alvo, Perfil do Consumidor, Matriz de Complexidade, Personas (Champion, Decisor, Influenciador), Dores, ` +
      `Fora do Alvo e Processo de Compra. Salve tudo direto no grafo e na memória real do workspace.`
    );
  }
  return (
    `Quero desenhar e atualizar o grafo da minha empresa e o ICP junto com você (estilo Grill me). ` +
    `Comece me perguntando o site da empresa (se ainda não estiver salvo) e conduza perguntas curtas e objetivas, ` +
    `uma por vez, para definirmos Organização Alvo, Perfil do Consumidor, Matriz de Complexidade, Personas, Dores, Fora do Alvo e Processo de Compra, ` +
    `salvando tudo direto no grafo e na memória real do workspace.`
  );
}

/**
 * Aba Memória (/app/memoria):
 * - Sub-aba "Grafo da empresa": exibe o grafo real do workspace (`CompanyGraphSection`, lido de
 *   `vault/company.md`) com assistente guiado "Desenhar com o Orbe" (estilo Grill me),
 *   para o usuário construir ICP, Organização Alvo e Perfil do Consumidor conversando com o bot
 *   a partir do site da empresa — sem preencher formulários manuais extensos.
 * - Sub-aba "Memória do workspace": exibe e edita a memória real do workspace (`SpaceMemorySection`,
 *   mesma base de Configurações -> Memória).
 */
export function MemoryGrifoPage({ workspaceName }: { workspaceName?: string } = {}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const queries = useSpaceQueries();
  const rpc = useSpaceRpc();
  const [subTab, setSubTab] = useState<MemorySubTab>("graph");
  const [websiteDraft, setWebsiteDraft] = useState("");
  const [startingInterview, setStartingInterview] = useState(false);

  const listOptions = queries.memory.list.queryOptions({ input: { scope: "user" } });
  const listQuery = useQuery({ ...listOptions, refetchOnMount: "always" });
  const docs = (listQuery.data ?? NO_DOCS) as typeof NO_DOCS;

  const botsQuery = useQuery(queries.bots.list.queryOptions());
  const bots = botsQuery.data ?? [];

  const grifoDoc = useMemo(() => docs.find((d) => d.path === ICP_GRIFO_PATH), [docs]);
  const grifoSummary = useMemo(() => {
    if (!grifoDoc) return [];
    const parsed = parseIcpGrifo(grifoDoc.content);
    const empty = emptyIcpGrifo();
    const entries: Array<{ label: string; value: string }> = [
      { label: t`Segment / Industry`, value: parsed.organizacaoAlvo.segmentoIndustria },
      { label: t`Region`, value: parsed.organizacaoAlvo.regiaoAtuacao },
      { label: t`Company size`, value: parsed.organizacaoAlvo.numeroColaboradores },
      { label: t`Annual revenue`, value: parsed.organizacaoAlvo.receitaAnual },
      { label: t`Company pains`, value: parsed.organizacaoAlvo.doresEmpresa },
      { label: t`Target role`, value: parsed.perfilConsumidor.cargoFuncao },
      { label: t`Buying role`, value: parsed.perfilConsumidor.papelProcessoCompra },
      { label: t`Frequent objections`, value: parsed.processoCompra.objecoesFrequentes },
    ];
    return entries.filter(
      (item) =>
        item.value.trim().length > 0 && item.value !== empty.organizacaoAlvo.segmentoIndustria,
    );
  }, [grifoDoc, t]);

  async function handleStartGrillMe(e?: React.FormEvent) {
    e?.preventDefault();
    if (startingInterview) return;
    const botId = findPrimaryBotId(bots);
    if (!botId) {
      toast.error(t`No bot available to start the interview`);
      return;
    }
    setStartingInterview(true);
    try {
      await rpc.threads.send({
        botId,
        text: buildGrillMePrompt(websiteDraft),
        clientNonce: crypto.randomUUID(),
      });
      navigate(`/app/${botId}`);
    } catch {
      toast.error(t`Could not start conversation with Orbe`);
    } finally {
      setStartingInterview(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={t`Seções da memória`}>
          {(
            [
              ["graph", t`Empresa`],
              ["icp", t`ICP`],
              ["personas", t`Personas`],
              ["memory", t`Anotações compartilhadas`],
              ["files", t`Arquivos`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              data-testid={`memory-tab-${id}`}
              aria-selected={subTab === id}
              onClick={() => setSubTab(id)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                subTab === id
                  ? "bg-primary/15 text-foreground"
                  : "text-muted-foreground hover:bg-foreground/[0.05]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === "graph" ? (
        <div className="flex flex-col gap-5">
          <form
            onSubmit={(e) => void handleStartGrillMe(e)}
            className="ui-card flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"
            data-testid="memory-grill-me-card"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Sparkles aria-hidden="true" className="size-4 text-primary" />
                <Trans>Design your ICP and memory with Orbe</Trans>
              </h2>
              <p className="text-xs text-muted-foreground">
                <Trans>
                  Share your company website and Orbe will research it, ask targeted questions one
                  by one, and build your Company Graph, Target Organization, and Buyer Profile
                  directly in workspace memory.
                </Trans>
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                value={websiteDraft}
                onChange={(e) => setWebsiteDraft(e.target.value)}
                placeholder={t`https://yourcompany.com.br`}
                aria-label={t`Company website`}
                className="h-9 w-full sm:w-60"
              />
              <Button
                type="submit"
                size="sm"
                disabled={startingInterview}
                data-testid="memory-grill-me-button"
              >
                <Sparkles aria-hidden="true" className="size-3.5" />
                {startingInterview ? <Trans>Opening Orbe…</Trans> : <Trans>Design with Orbe</Trans>}
              </Button>
            </div>
          </form>

          <CompanyGraphSection workspaceName={workspaceName} />

          {grifoSummary.length > 0 ? (
            <section
              className="ui-card flex flex-col gap-3 p-4"
              aria-label={t`ICP summary saved in memory`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  <Trans>Target Organization and Buyer Profile</Trans>
                </h3>
                <button
                  type="button"
                  onClick={() => setSubTab("icp")}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  <Trans>Abrir ICP</Trans>
                </button>
              </div>
              <dl className="grid gap-3 md:grid-cols-2">
                {grifoSummary.map((item) => (
                  <div key={item.label} className="rounded-lg bg-muted/50 px-3 py-2">
                    <dt className="text-[11px] font-medium text-muted-foreground">{item.label}</dt>
                    <dd className="mt-0.5 text-xs text-foreground">{item.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
        </div>
      ) : subTab === "icp" ? (
        <IcpTab />
      ) : subTab === "personas" ? (
        <PersonasTab />
      ) : subTab === "files" ? (
        <SpaceKnowledgeSection />
      ) : (
        <SpaceMemorySection />
      )}
    </div>
  );
}
