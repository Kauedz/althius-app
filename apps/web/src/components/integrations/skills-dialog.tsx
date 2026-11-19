import type { CapabilityInstall } from "@althius/contracts";
import { PluginPreviewSchema } from "@althius/contracts";
import { installedPluginParts, sanitizeConnectorName } from "@althius/core";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@althius/ui-web";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState } from "react";
import { useSpaceQueries } from "../../lib/query";
import { AgentSkills } from "../../pages/KnowledgeSection";
import type { PluginSelection } from "./plugin-marketplace";
import { PluginDetail, PluginLogo, ROW_HOVER } from "./plugin-marketplace";

const NO_SERVERS: never[] = [];
const NOT_ASSIGNED = new Set<string>();

function skillCount(install: CapabilityInstall) {
  const parsed = PluginPreviewSchema.safeParse(install.config);
  return parsed.success ? parsed.data.skills.length : 0;
}

/**
 * Your skills in this space, and the ones a plugin installed earlier added. Skills are made here, so there is nothing to
 * browse or import: the plugins section only shows when one was already installed.
 */
export function SkillsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const [selection, setSelection] = useState<PluginSelection | null>(null);
  const installs = useQuery(queries.capabilities.list.queryOptions());
  const pluginInstalls = (installs.data ?? []).filter((row) => row.kind === "plugin");
  const skillSets = pluginInstalls.filter(
    (row) => installedPluginParts(row.config).includes("skills") && skillCount(row) > 0,
  );

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queries.capabilities.key() }),
      queryClient.invalidateQueries({ queryKey: queries.agentSkills.key() }),
    ]);
  }

  function content() {
    if (selection)
      return (
        <PluginDetail
          key={selection.installedSource}
          selection={selection}
          installs={pluginInstalls}
          servers={NO_SERVERS}
          assigned={NOT_ASSIGNED}
          skillsOnly
          onBack={() => setSelection(null)}
          onChanged={refresh}
        />
      );
    return (
      <div className="space-y-8">
        <section data-testid="your-skills">
          <h3 className="mb-2 px-2.5 text-[14px] font-medium text-muted-foreground">
            <Trans>Your skills</Trans>
          </h3>
          <div className="px-2.5">
            <AgentSkills />
          </div>
        </section>
        {skillSets.length ? (
          <section data-testid="plugin-skill-sets">
            <h3 className="mb-2 px-2.5 text-[14px] font-medium text-muted-foreground">
              <Trans>Plugins</Trans>
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {skillSets.map((install) => {
                const set: PluginSelection = {
                  source: install.source,
                  installedSource: install.source,
                  name: install.name,
                };
                return (
                  <button
                    key={install.id}
                    type="button"
                    data-testid="plugin-skill-set"
                    onClick={() => setSelection(set)}
                    className={`flex min-w-0 items-center gap-3 rounded-xl px-2.5 py-2 text-start focus-visible:outline-none ${ROW_HOVER}`}
                  >
                    <PluginLogo name={set.name} logo={set.logo} site={set.site} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">
                        {sanitizeConnectorName(set.name)}
                      </span>
                      <span className="block truncate text-[13px] text-muted-foreground">
                        <Plural value={skillCount(install)} one="# skill" other="# skills" />
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}
      </div>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-[680px] max-h-[calc(100%-2rem)] w-[920px] max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden rounded-2xl bg-panel p-0 sm:max-w-[920px]"
      >
        <DialogHeader className="flex-row items-start justify-between px-6 pt-6">
          <DialogTitle className="font-light text-[24px] leading-tight text-foreground">
            <Trans>Skills</Trans>
          </DialogTitle>
          <DialogClose
            render={<Button variant="ghost" size="icon-sm" aria-label={t`Close skills`} />}
          >
            <X />
          </DialogClose>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-5 pb-6">{content()}</div>
      </DialogContent>
    </Dialog>
  );
}
