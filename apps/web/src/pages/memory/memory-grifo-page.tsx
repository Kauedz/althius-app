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
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@althius/ui-web";
import { t as translate } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import type { FormEvent, ReactNode } from "react";
import { useMemo, useRef, useState } from "react";
import { openModuleCopilot } from "../../lib/copilot-context";
import { useSpaceQueries } from "../../lib/query";
import { CompanyGraphSection } from "../company-graph";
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
 * - Formulário direto de ICP editável inline (`IcpTab`) sem sair da tela, com opção de preencher
 *   ao vivo pelo Copiloto lateral (`openModuleCopilot`).
 * - Cards rápidos de visão geral (`Personas`, `Regras de cadência`, `Notas compartilhadas`, `Arquivos`,
 *   `Empresa`) + Grafo da empresa (`CompanyGraphSection`).
 */
export function MemoryGrifoPage({ workspaceName }: { workspaceName?: string } = {}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [openSection, setOpenSection] = useState<MemorySection | null>(null);
  const [websiteDraft, setWebsiteDraft] = useState("");
  const icpSectionRef = useRef<HTMLElement | null>(null);

  const listOptions = queries.memory.list.queryOptions({ input: { scope: "user" } });
  const listQuery = useQuery({ ...listOptions, refetchOnMount: "always" });
  const docs = (listQuery.data ?? NO_DOCS) as typeof NO_DOCS;

  const factsOptions = queries.memory.listFacts.queryOptions({ input: { limit: 100 } });
  const factsQuery = useQuery({ ...factsOptions, refetchOnMount: "always" });
  const factsCount = factsQuery.data?.length ?? 0;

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

  function handleStartGrillMe(e?: FormEvent) {
    e?.preventDefault();
    openModuleCopilot({
      prompt: buildGrillMePrompt(websiteDraft),
      autoSend: true,
    });
  }

  function handleOpenSection(section: MemorySection) {
    if (section === "icp") {
      icpSectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      return;
    }
    setOpenSection(section);
  }

  const sections: Record<
    Exclude<MemorySection, "icp">,
    { title: string; width: string; body: ReactNode }
  > = {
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
  const current = openSection && openSection !== "icp" ? sections[openSection] : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pb-10">
      <section ref={icpSectionRef} className="@container">
        <IcpTab />
      </section>

      <MemoryOverview
        icp={progress.icp}
        personas={progress.personas}
        cadence={{ filled: cadenceCount }}
        notes={{ filled: notes }}
        files={{ filled: files, total: fileDefs.length }}
        onOpen={handleOpenSection}
        website={websiteDraft}
        onWebsiteChange={setWebsiteDraft}
        onDesign={handleStartGrillMe}
        designing={false}
      />

      <CompanyGraphSection workspaceName={workspaceName} />

      <Sheet open={current !== null} onOpenChange={(open) => !open && setOpenSection(null)}>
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
