import { Button, cn, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  Building2,
  ChevronRight,
  FileText,
  ListChecks,
  NotebookText,
  Sparkles,
  Target,
  UsersRound,
} from "lucide-react";
import type { FormEvent, ReactNode } from "react";

export type MemorySection = "icp" | "personas" | "cadence" | "notes" | "files";

/** How much of a section is filled: "3/10", or a bare count when there is no total. */
export type MemoryProgress = { filled: number; total?: number };

function Chip({ progress }: { progress: MemoryProgress }) {
  const text =
    progress.total === undefined ? `${progress.filled}` : `${progress.filled}/${progress.total}`;
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center self-start rounded-full bg-muted px-2.5 text-[12px] tabular-nums",
        progress.filled === 0 ? "text-muted-foreground" : "text-foreground",
      )}
    >
      {text}
    </span>
  );
}

function IconTile({ children }: { children: ReactNode }) {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-foreground">
      {children}
    </span>
  );
}

function SectionCard({
  section,
  title,
  description,
  icon,
  progress,
  onOpen,
}: {
  section: MemorySection;
  title: string;
  description: string;
  icon: ReactNode;
  progress: MemoryProgress;
  onOpen: (section: MemorySection) => void;
}) {
  return (
    <button
      type="button"
      data-testid={`memory-card-${section}`}
      onClick={() => onOpen(section)}
      className="ui-card group/card flex flex-col gap-3 rounded-2xl bg-card p-4 text-start transition-colors hover:bg-muted/40 focus-brand"
    >
      <span className="flex items-center gap-3">
        <IconTile>{icon}</IconTile>
        <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-foreground">
          {title}
        </span>
        <ChevronRight
          aria-hidden="true"
          className="size-4 text-muted-foreground transition-transform group-hover/card:translate-x-0.5 motion-reduce:transition-none"
        />
      </span>
      <span className="text-[13px] text-muted-foreground">{description}</span>
      <Chip progress={progress} />
    </button>
  );
}

/**
 * What the memory holds, at a glance: a card per section with how much of it is filled, each opening its editor,
 * and the company card that starts the interview with Orbe.
 */
export function MemoryOverview({
  icp,
  personas,
  cadence,
  notes,
  files,
  onOpen,
  website,
  onWebsiteChange,
  onDesign,
  designing,
}: {
  icp: MemoryProgress;
  personas: MemoryProgress;
  cadence: MemoryProgress;
  notes: MemoryProgress;
  files: MemoryProgress;
  onOpen: (section: MemorySection) => void;
  website: string;
  onWebsiteChange: (value: string) => void;
  onDesign: (event?: FormEvent) => void;
  designing: boolean;
}) {
  const { t } = useLingui();
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="memory-overview">
      <SectionCard
        section="icp"
        title={t`ICP`}
        description={t`Quem é o cliente ideal: a empresa-alvo e o comprador.`}
        icon={<Target aria-hidden="true" className="size-4" />}
        progress={icp}
        onOpen={onOpen}
      />
      <SectionCard
        section="personas"
        title={t`Personas`}
        description={t`Champion, decisor e influenciador de cada compra.`}
        icon={<UsersRound aria-hidden="true" className="size-4" />}
        progress={personas}
        onOpen={onOpen}
      />
      <SectionCard
        section="cadence"
        title={t`Regras de cadência`}
        description={t`Como as mensagens são escritas e como a cadência corre.`}
        icon={<ListChecks aria-hidden="true" className="size-4" />}
        progress={cadence}
        onOpen={onOpen}
      />
      <SectionCard
        section="notes"
        title={t`Anotações compartilhadas`}
        description={t`O que os agentes aprenderam e guardaram para todos.`}
        icon={<NotebookText aria-hidden="true" className="size-4" />}
        progress={notes}
        onOpen={onOpen}
      />
      <SectionCard
        section="files"
        title={t`Arquivos`}
        description={t`Documentos que os agentes sempre levam em conta.`}
        icon={<FileText aria-hidden="true" className="size-4" />}
        progress={files}
        onOpen={onOpen}
      />
      <form
        onSubmit={onDesign}
        data-testid="memory-grill-me-card"
        className="ui-card flex flex-col gap-3 rounded-2xl p-4 sm:col-span-2 xl:col-span-1"
      >
        <span className="flex items-center gap-3">
          <IconTile>
            <Building2 aria-hidden="true" className="size-4" />
          </IconTile>
          <span className="text-[15px] font-medium text-foreground">
            <Trans>Empresa</Trans>
          </span>
        </span>
        <span className="text-[13px] text-muted-foreground">
          <Trans>O Orbe lê o site e monta o grafo com você.</Trans>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <Input
            value={website}
            onChange={(event) => onWebsiteChange(event.target.value)}
            placeholder={t`https://yourcompany.com.br`}
            aria-label={t`Company website`}
            className="h-9 w-full rounded-full text-[13px] sm:w-72"
          />
          <Button
            type="submit"
            disabled={designing}
            data-testid="memory-grill-me-button"
            className="h-9 rounded-full"
          >
            <Sparkles aria-hidden="true" className="size-4" />
            {designing ? <Trans>Opening Orbe…</Trans> : <Trans>Design with Orbe</Trans>}
          </Button>
        </span>
      </form>
    </div>
  );
}
