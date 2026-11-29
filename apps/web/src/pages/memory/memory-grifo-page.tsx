import {
  CADENCE_RULES_PATH,
  countCadenceRules,
  emptyIcpGrifo,
  ICP_GRIFO_PATH,
  isKnowledgeProposalPath,
  isSpaceKnowledgePath,
  parseCadenceRules,
  parseIcpGrifo,
  SPACE_KNOWLEDGE_DOCUMENTS,
} from "@althius/contracts";
import { Sheet, SheetContent, SheetHeader, SheetTitle, toast } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSpaceQueries } from "../../lib/query";
import { useSpaceRpc } from "../../lib/space-rpc";
import { CompanyGraphSection, findPrimaryBotId } from "../company-graph";
import { SpaceKnowledgeSection, SpaceMemorySection } from "../KnowledgeSection";
import { CadenceRulesEditor } from "./memory-cadence-rules";
import { IcpTab, icpProgress, PersonasTab } from "./memory-icp-tabs";
import type { MemorySection } from "./memory-overview";
import { MemoryOverview } from "./memory-overview";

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
  const [openSection, setOpenSection] = useState<MemorySection | null>(null);
  const [websiteDraft, setWebsiteDraft] = useState("");
  const [startingInterview, setStartingInterview] = useState(false);

  const listOptions = queries.memory.list.queryOptions({ input: { scope: "user" } });
  const listQuery = useQuery({ ...listOptions, refetchOnMount: "always" });
  const docs = (listQuery.data ?? NO_DOCS) as typeof NO_DOCS;

  const botsQuery = useQuery(queries.bots.list.queryOptions());
  const bots = botsQuery.data ?? [];

  const grifoDoc = useMemo(() => docs.find((d) => d.path === ICP_GRIFO_PATH), [docs]);
  const progress = useMemo(
    () => icpProgress(grifoDoc ? parseIcpGrifo(grifoDoc.content) : emptyIcpGrifo()),
    [grifoDoc],
  );
  const cadenceDoc = docs.find(
    (doc) => doc.path === CADENCE_RULES_PATH || doc.path === "cadence-rules.md",
  );
  const cadenceCount = cadenceDoc ? countCadenceRules(parseCadenceRules(cadenceDoc.content)) : 0;
  const notes = docs.filter(
    (doc) => !isSpaceKnowledgePath(doc.path) && !isKnowledgeProposalPath(doc.path),
  ).length;
  // The cadence rules have their own card, so they are not counted among the files.
  const fileDefs = SPACE_KNOWLEDGE_DOCUMENTS.filter((def) => def.id !== "cadence");
  const files = fileDefs.filter((def) =>
    docs.some((doc) => doc.path === def.vaultPath || doc.path === def.unvaultPath),
  ).length;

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

  const sections: Record<MemorySection, { title: string; width: string; body: ReactNode }> = {
    icp: { title: t`ICP`, width: "data-[side=right]:sm:max-w-3xl", body: <IcpTab /> },
    personas: {
      title: t`Personas`,
      width: "data-[side=right]:sm:max-w-5xl",
      body: <PersonasTab />,
    },
    cadence: {
      title: t`Regras de cadência`,
      width: "data-[side=right]:sm:max-w-2xl",
      body: <CadenceRulesEditor />,
    },
    notes: {
      title: t`Anotações compartilhadas`,
      width: "data-[side=right]:sm:max-w-2xl",
      body: <SpaceMemorySection plain />,
    },
    files: {
      title: t`Arquivos`,
      width: "data-[side=right]:sm:max-w-2xl",
      body: <SpaceKnowledgeSection />,
    },
  };
  const current = openSection ? sections[openSection] : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 pb-10">
      <MemoryOverview
        icp={progress.icp}
        personas={progress.personas}
        cadence={{ filled: cadenceCount }}
        notes={{ filled: notes }}
        files={{ filled: files, total: fileDefs.length }}
        onOpen={setOpenSection}
        website={websiteDraft}
        onWebsiteChange={setWebsiteDraft}
        onDesign={(event) => void handleStartGrillMe(event)}
        designing={startingInterview}
      />

      <CompanyGraphSection workspaceName={workspaceName} />

      <Sheet open={openSection !== null} onOpenChange={(open) => !open && setOpenSection(null)}>
        <SheetContent
          side="right"
          initialFocus={false}
          className={`data-[side=right]:w-full ${current?.width ?? ""}`}
        >
          <SheetHeader>
            <SheetTitle>{current?.title}</SheetTitle>
          </SheetHeader>
          <div className="@container min-h-0 flex-1 overflow-y-auto px-4 pb-6">{current?.body}</div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
