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
import { newClientId } from "@althius/core";
import { Sheet, SheetContent, SheetHeader, SheetTitle, toast } from "@althius/ui-web";
import { t as translate } from "@lingui/core/macro";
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
import { MemoryFactsList } from "./memory-facts-list";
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
    return translate`I want to draw and update my company's graph and ICP with you (Grill me style). Our website is ${trimmed}. Research the site first, bring a summary of what you understood and ask me short, objective questions, one at a time, so we define the Target Organization, Consumer Profile, Complexity Matrix, Personas (Champion, Decision maker, Influencer), Pains, Out of Target and Buying Process. Save everything straight into the graph and the workspace's real memory.`;
  }
  return translate`I want to draw and update my company's graph and ICP with you (Grill me style). Start by asking for the company's website (if it isn't saved yet) and lead with short, objective questions, one at a time, so we define the Target Organization, Consumer Profile, Complexity Matrix, Personas, Pains, Out of Target and Buying Process, saving everything straight into the graph and the workspace's real memory.`;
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

  const factsOptions = queries.memory.listFacts.queryOptions({ input: { limit: 100 } });
  const factsQuery = useQuery({ ...factsOptions, refetchOnMount: "always" });
  const factsCount = factsQuery.data?.length ?? 0;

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
  const notes =
    docs.filter((doc) => !isSpaceKnowledgePath(doc.path) && !isKnowledgeProposalPath(doc.path))
      .length + factsCount;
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
        clientNonce: newClientId(),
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
      title: t`Cadence rules`,
      width: "data-[side=right]:sm:max-w-2xl",
      body: <CadenceRulesEditor />,
    },
    notes: {
      title: t`Shared notes`,
      width: "data-[side=right]:sm:max-w-2xl",
      body: (
        <>
          <MemoryFactsList />
          <SpaceMemorySection plain />
        </>
      ),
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
