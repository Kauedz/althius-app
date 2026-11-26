import type { Bot, CompanyProfile, MemoryDocument } from "@althius/contracts";
import {
  COMPANY_PROFILE_PATH,
  canEditSpaceMemoryPath,
  emptyCompanyProfile,
  isPrimaryBot,
  onboardingProgress,
  parseCompanyProfile,
  writeCompanyProfile,
} from "@althius/contracts";
import { fetchFresh, writeSaved } from "@althius/core/query";
import { Badge, cn, Skeleton, Tooltip, TooltipContent, TooltipTrigger } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { ORPCError } from "@orpc/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CSSProperties } from "react";
import { Fragment, useEffect, useId, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSpaceQueries } from "../../lib/query";
import { useSpaceRpc } from "../../lib/space-rpc";
import { CompanyGraphPanel, useCategoryLabels } from "./company-graph-panel";
import "./company-graph.css";
import { clampGraphZoom } from "./graph-camera";
import { categoryDelay, edgeDelay, INTRO_MS, leafDelay } from "./graph-motion";
import type { GraphLeafPosition, GraphNodeCategory } from "./layout";
import {
  CATEGORY_COLOR_CLASS,
  computeCompanyGraphLayout,
  curvedEdgePath,
  GRAPH_CENTER_ID,
  groupBounds,
} from "./layout";
import { ScribbleDot } from "./scribble-dot";
import { useGraphCamera } from "./use-graph-camera";
import { useGraphFocus } from "./use-graph-focus";

export { clampGraphZoom };

export const ONBOARDING_CONTINUE_PROMPT = "Quero continuar o onboarding.";
const MEMORY_REVISION_CONFLICT_ERROR = "memory_revision_conflict";

export function findPrimaryBotId(bots: readonly Pick<Bot, "id" | "spawnKey">[]): string | null {
  const primary =
    bots.find((bot) => isPrimaryBot(bot)) ?? bots.find((bot) => bot.id === "orb") ?? bots[0];
  return primary?.id ?? null;
}

/** Chip discreto de progresso do onboarding (< 100%). Em 100% desaparece. */
export function OnboardingBadge({
  percent,
  onClick,
  testId = "onboarding-badge",
}: {
  percent: number;
  onClick?: () => void;
  testId?: string;
}) {
  if (percent >= 100) return null;
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className="inline-flex items-center rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <Badge
        variant="outline"
        className="cursor-pointer gap-1.5 text-[11px] font-medium text-foreground hover:bg-muted"
      >
        <Trans>Onboarding {percent}%</Trans>
      </Badge>
    </button>
  );
}

/** Where a node sits, when it arrives (--cg-delay) and how far the pointer moves it (--cg-depth). */
function nodeStyle(x: number, y: number, delayMs: number, depth: number): CSSProperties {
  return {
    left: `${x}px`,
    top: `${y}px`,
    transform: "translate(-50%, -50%)",
    "--cg-delay": `${delayMs}ms`,
    "--cg-depth": depth,
  } as CSSProperties;
}

/** What lights up and dims as a node is pointed at (see use-graph-focus), and the press feedback of every node. */
const NODE_FOCUS =
  "transition-[opacity,color,background-color,box-shadow,scale,translate] duration-200 ease-out-soft motion-reduce:transition-none active:scale-[0.97] data-[focus=dim]:opacity-35 data-[focus=hot]:shadow-[inset_0_0_0_1px_var(--primary)]";
const EDGE_FOCUS =
  "transition-[opacity,stroke] duration-200 ease-out-soft motion-reduce:transition-none data-[focus=dim]:opacity-20 data-[focus=hot]:stroke-primary/70";

/** Componente puro/controlado do grafo da empresa e painel lateral. */
export function CompanyGraph({
  profile,
  workspaceName,
  docExists = true,
  canEdit = true,
  busy = false,
  error = null,
  onSaveProfile,
  onContinueOnboarding,
}: {
  profile: CompanyProfile;
  workspaceName?: string;
  docExists?: boolean;
  canEdit?: boolean;
  busy?: boolean;
  error?: string | null;
  onSaveProfile: (next: CompanyProfile) => Promise<boolean>;
  onContinueOnboarding?: () => void;
}) {
  const { t } = useLingui();
  const { labels } = useCategoryLabels();
  const patternId = useId();

  const companyName = profile.name?.trim() || workspaceName?.trim() || t`Company`;
  const effectiveProfile = useMemo(
    () => (docExists ? profile : emptyCompanyProfile(companyName)),
    [docExists, profile, companyName],
  );
  const progress = useMemo(() => onboardingProgress(effectiveProfile), [effectiveProfile]);
  const layout = useMemo(() => computeCompanyGraphLayout(effectiveProfile), [effectiveProfile]);

  const [selectedCategory, setSelectedCategory] = useState<GraphNodeCategory | null>(null);
  const { camera, viewportRef, planeRef, zoomLabelRef, patternRef, atMin, atMax } =
    useGraphCamera(layout);

  // The entrance is staggered only once; what is added later just appears.
  const [intro, setIntro] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setIntro(false), INTRO_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const delay = (ms: number) => (intro ? ms : 0);

  const categoryIndexOf = (id: string) => layout.categories.findIndex((c) => c.id === id);
  const leavesByCategory = useMemo(() => {
    const byCategory = new Map<string, GraphLeafPosition[]>();
    for (const leaf of layout.leaves) {
      byCategory.set(leaf.category, [...(byCategory.get(leaf.category) ?? []), leaf]);
    }
    return byCategory;
  }, [layout]);
  useGraphFocus({ viewportRef, planeRef, layout, selected: selectedCategory, camera });

  // Choosing a category brings it and its items into frame; choosing the company shows the whole graph again.
  function select(category: GraphNodeCategory | null) {
    setSelectedCategory(category);
    if (category === null) camera.fit();
    else camera.frame(groupBounds(layout, category));
  }

  return (
    <section data-testid="company-graph-section" className="@container">
      <div className="ui-card flex flex-col overflow-hidden rounded-[14px] @5xl:flex-row">
        {/* Área do Grafo */}
        <div
          ref={viewportRef}
          data-testid="company-graph-viewport"
          className="relative h-[440px] flex-none cursor-grab touch-pan-y overflow-hidden bg-background/40 select-none data-[dragging=true]:cursor-grabbing @5xl:h-[500px] @5xl:flex-1"
        >
          {/* Grade discreta de pontos no fundo */}
          <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
            <defs>
              <pattern
                ref={patternRef}
                id={patternId}
                width="22"
                height="22"
                patternUnits="userSpaceOnUse"
              >
                <circle cx="2" cy="2" r="0.75" className="fill-muted-foreground/20" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${patternId})`} />
          </svg>

          {/* Plano transformável (pan + zoom) */}
          <div
            data-testid="company-graph-plane"
            ref={planeRef}
            style={{
              width: `${layout.width}px`,
              height: `${layout.height}px`,
              transformOrigin: "0 0",
            }}
            className="absolute start-0 top-0"
          >
            {/* Arestas do grafo em SVG */}
            <svg
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              className="pointer-events-none absolute inset-0 size-full overflow-visible"
              aria-hidden="true"
            >
              {/* Curvas que saem e chegam na horizontal: do nó central às categorias e destas aos itens */}
              {layout.categories.map((cat, index) => (
                <path
                  key={`edge-cat-${cat.id}`}
                  data-testid={`graph-edge-category-${cat.id}`}
                  data-edge-to={cat.id}
                  d={curvedEdgePath(layout.center.x, layout.center.y, cat.x, cat.y)}
                  pathLength={1}
                  fill="none"
                  strokeWidth={1}
                  strokeLinecap="round"
                  style={
                    { "--cg-delay": `${delay(edgeDelay(categoryDelay(index)))}ms` } as CSSProperties
                  }
                  className={cn("cg-edge", EDGE_FOCUS, "stroke-muted-foreground/35")}
                />
              ))}
              {layout.leaves.map((leaf) => (
                <path
                  key={`edge-leaf-${leaf.id}`}
                  data-testid={`graph-edge-leaf-${leaf.id}`}
                  data-edge-to={leaf.id}
                  d={curvedEdgePath(leaf.fromX, leaf.fromY, leaf.x, leaf.y)}
                  pathLength={1}
                  fill="none"
                  strokeWidth={0.75}
                  strokeLinecap="round"
                  style={
                    {
                      "--cg-delay": `${delay(edgeDelay(leafDelay(categoryIndexOf(leaf.category), leaf)))}ms`,
                    } as CSSProperties
                  }
                  className={cn("cg-edge", EDGE_FOCUS, "stroke-border")}
                />
              ))}
            </svg>

            {/* Nó central (empresa), depois cada categoria seguida dos seus itens: é a ordem do teclado */}
            <button
              type="button"
              data-testid="graph-center-node"
              data-node-id={GRAPH_CENTER_ID}
              aria-label={companyName}
              aria-pressed={selectedCategory === null}
              onClick={() => select(null)}
              style={nodeStyle(layout.center.x, layout.center.y, 0, 0)}
              className={cn(
                "cg-node",
                NODE_FOCUS,
                "absolute z-30 inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-[0_0_0_6px_color-mix(in_oklab,var(--primary)_14%,transparent),0_8px_24px_-8px_color-mix(in_oklab,var(--primary)_45%,transparent)] hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                selectedCategory === null &&
                  "ring-2 ring-primary/50 ring-offset-2 ring-offset-background",
              )}
            >
              <ScribbleDot className="size-3.5 shrink-0 fill-current" />
              <span className="max-w-[184px] truncate">{companyName}</span>
            </button>

            {layout.categories.map((cat, index) => {
              const catLabel = labels[cat.id];
              const isSelected = selectedCategory === cat.id;
              const complete = !cat.isList || cat.count > 0;
              const accessibleLabel = cat.isList ? `${catLabel} ${cat.count}` : catLabel;

              return (
                <Fragment key={cat.id}>
                  <button
                    type="button"
                    data-testid={`graph-category-${cat.id}`}
                    data-node-id={cat.id}
                    aria-label={accessibleLabel}
                    aria-pressed={isSelected}
                    onClick={() => select(cat.id)}
                    style={nodeStyle(cat.x, cat.y, delay(categoryDelay(index)), 0.5)}
                    className={cn(
                      "cg-node",
                      NODE_FOCUS,
                      "absolute z-20 inline-flex h-7 items-center gap-1.5 rounded-full bg-card px-3 text-xs font-medium text-foreground shadow-[inset_0_0_0_0.5px_color-mix(in_oklab,var(--foreground)_18%,transparent),0_1px_2px_rgb(0_0_0/0.06)] hover:-translate-y-px hover:shadow-[inset_0_0_0_0.5px_color-mix(in_oklab,var(--foreground)_30%,transparent),0_4px_12px_-4px_rgb(0_0_0/0.18)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      isSelected &&
                        "bg-primary/[0.1] text-foreground shadow-[inset_0_0_0_1px_var(--primary)]",
                    )}
                  >
                    <ScribbleDot
                      className={cn("size-2.5 shrink-0 fill-current", CATEGORY_COLOR_CLASS[cat.id])}
                      seed={cat.id}
                    />
                    <span>{catLabel}</span>
                    {cat.isList ? (
                      // No loose numbers on the graph: the count stays for screen readers only.
                      <span data-testid={`graph-category-count-${cat.id}`} className="sr-only">
                        {cat.count}
                      </span>
                    ) : null}
                    <span
                      aria-hidden="true"
                      data-testid={`graph-category-status-${cat.id}`}
                      title={complete ? t`Completo` : t`Falta preencher`}
                      className={cn(
                        "ms-0.5 inline-block size-1.5 rounded-full",
                        complete ? "bg-emerald-500" : "bg-amber-500",
                      )}
                    />
                  </button>

                  {(leavesByCategory.get(cat.id) ?? []).map((leaf) => (
                    <Tooltip key={leaf.id}>
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            data-testid={`graph-leaf-${leaf.id}`}
                            data-node-id={leaf.id}
                            aria-label={leaf.fullText}
                            onClick={() => select(leaf.category)}
                            style={nodeStyle(leaf.x, leaf.y, delay(leafDelay(index, leaf)), 1)}
                            className={cn(
                              "cg-node",
                              NODE_FOCUS,
                              "absolute z-10 inline-flex h-6 max-w-[185px] items-center gap-1.5 rounded-full bg-card/80 px-2.5 text-[11px] text-muted-foreground shadow-[inset_0_0_0_0.5px_color-mix(in_oklab,var(--foreground)_14%,transparent)] backdrop-blur-[2px] hover:text-foreground hover:shadow-[inset_0_0_0_0.5px_color-mix(in_oklab,var(--foreground)_30%,transparent)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                              selectedCategory === leaf.category &&
                                "text-foreground shadow-[inset_0_0_0_0.5px_color-mix(in_oklab,var(--primary)_60%,transparent)]",
                            )}
                          />
                        }
                      >
                        <ScribbleDot
                          className={cn(
                            "size-2 shrink-0 fill-current",
                            CATEGORY_COLOR_CLASS[leaf.category],
                          )}
                          seed={leaf.id}
                        />
                        <span className="truncate">{leaf.truncatedText}</span>
                      </TooltipTrigger>
                      <TooltipContent>{leaf.fullText}</TooltipContent>
                    </Tooltip>
                  ))}
                </Fragment>
              );
            })}
          </div>

          {progress.percent < 100 ? (
            <div className="absolute start-4 top-4 z-30">
              <OnboardingBadge percent={progress.percent} onClick={onContinueOnboarding} />
            </div>
          ) : null}

          {/* Legend: what each node colour stands for. */}
          <ul
            data-testid="graph-legend"
            data-graph-control
            className="menu-surface absolute start-4 bottom-4 z-30 hidden max-w-[calc(100%-10rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-full px-3 py-1.5 text-[11px] text-muted-foreground sm:flex"
          >
            {layout.categories.map((cat) => (
              <li key={cat.id} className="flex items-center gap-1.5">
                <ScribbleDot
                  className={cn("size-2 shrink-0 fill-current", CATEGORY_COLOR_CLASS[cat.id])}
                  seed={`legend-${cat.id}`}
                />
                {labels[cat.id]}
              </li>
            ))}
          </ul>

          {/* Controle de zoom no canto inferior direito */}
          <div
            data-testid="graph-zoom-controls"
            data-graph-control
            className="menu-surface absolute end-4 bottom-4 z-30 inline-flex h-8 items-center rounded-full px-0.5"
          >
            <button
              type="button"
              data-testid="graph-zoom-out"
              aria-label={t`Zoom out`}
              disabled={atMin}
              onClick={() => camera.zoomBy(-1)}
              className="grid size-7 place-items-center rounded-full text-sm text-muted-foreground transition-colors duration-[120ms] hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-40"
            >
              −
            </button>
            <span
              ref={zoomLabelRef}
              data-testid="graph-zoom-value"
              className="min-w-[44px] px-1 text-center text-xs font-medium text-foreground tabular-nums"
            >
              100%
            </span>
            <button
              type="button"
              data-testid="graph-zoom-in"
              aria-label={t`Zoom in`}
              disabled={atMax}
              onClick={() => camera.zoomBy(1)}
              className="grid size-7 place-items-center rounded-full text-sm text-muted-foreground transition-colors duration-[120ms] hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-40"
            >
              +
            </button>
          </div>
        </div>

        {/* Painel lateral direito (~340px em desktop, abaixo em mobile) */}
        <CompanyGraphPanel
          profile={effectiveProfile}
          companyName={companyName}
          selectedCategory={selectedCategory}
          canEdit={canEdit}
          busy={busy}
          docExists={docExists}
          progress={progress}
          error={error}
          onSaveProfile={onSaveProfile}
          onContinueOnboarding={onContinueOnboarding}
        />
      </div>
    </section>
  );
}

const NO_DOCS: MemoryDocument[] = [];
const NO_BOTS: Bot[] = [];

/** Seção conectada à API de memória para uso na tela de Memória. */
export function CompanyGraphSection({
  workspaceName,
  viewerRole,
  onContinue,
  onClose,
}: {
  workspaceName?: string;
  viewerRole?: "owner" | "admin" | "member" | "viewer";
  onContinue?: () => void;
  onClose?: () => void;
} = {}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const list = queries.memory.list.queryOptions({ input: { scope: "user" } });
  const listQuery = useQuery({ ...list, refetchOnMount: "always" });
  const docs = listQuery.data ?? NO_DOCS;
  const loading = listQuery.isPending;

  const botsQuery = useQuery(queries.bots.list.queryOptions());
  const bots = botsQuery.data ?? NO_BOTS;

  const meQuery = useQuery(
    queries.me?.queryOptions
      ? queries.me.queryOptions()
      : { queryKey: ["me"], queryFn: async () => ({ isSpaceOwner: true }) },
  );
  const isSpaceOwner = Boolean(meQuery.data?.isSpaceOwner);
  const cachedMembers = queries.spaces?.members?.list?.queryKey
    ? queryClient.getQueryData<{
        yourRole?: "owner" | "admin" | "member" | "viewer";
      }>(queries.spaces.members.list.queryKey())
    : undefined;
  const effectiveRole: "owner" | "admin" | "member" | "viewer" =
    viewerRole ?? (isSpaceOwner ? "owner" : (cachedMembers?.yourRole ?? "member"));
  const canEdit = canEditSpaceMemoryPath(COMPANY_PROFILE_PATH, effectiveRole);
  const readOnlyError = t`Only space owners and admins can edit this document`;

  const doc = docs.find((d) => d.path === COMPANY_PROFILE_PATH);
  const profile = useMemo(
    () => (doc ? parseCompanyProfile(doc.content) : emptyCompanyProfile(workspaceName)),
    [doc, workspaceName],
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSaveProfile(next: CompanyProfile): Promise<boolean> {
    if (busy || !canEdit) return false;
    setBusy(true);
    setError(null);
    try {
      const nextContent = writeCompanyProfile(doc?.content ?? "", next);
      const saved = await rpc.memory.save({
        documentId: doc?.id,
        scope: "user",
        path: COMPANY_PROFILE_PATH,
        content: nextContent,
        expectedRevision: doc?.revision,
      });
      await writeSaved(queryClient, list.queryKey, (current) => {
        const withoutPrev = (current ?? []).filter(
          (item) => item.id !== saved.id && item.path !== COMPANY_PROFILE_PATH,
        );
        return [...withoutPrev, saved];
      });
      return true;
    } catch (err) {
      if (
        (err instanceof ORPCError && err.code === "CONFLICT") ||
        (err instanceof Error && err.message === MEMORY_REVISION_CONFLICT_ERROR)
      ) {
        setError(t`Document changed. Reopen to edit the latest version.`);
        try {
          await fetchFresh(queryClient, list);
        } catch {
          // Mantém o estado de erro caso a atualização falhe
        }
      } else if (err instanceof ORPCError && err.code === "FORBIDDEN") {
        setError(readOnlyError);
      } else {
        setError(t`Could not save`);
      }
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleContinueOnboarding() {
    if (onContinue) {
      onContinue();
      return;
    }
    const botId = findPrimaryBotId(bots);
    if (!botId) return;
    try {
      await rpc.threads.send({
        botId,
        text: ONBOARDING_CONTINUE_PROMPT,
        clientNonce: crypto.randomUUID(),
      });
    } catch {
      // Navega para a conversa mesmo se o envio falhar
    }
    onClose?.();
    navigate(`/app/${botId}`);
  }

  if (loading) {
    return (
      <section data-testid="company-graph-loading">
        <Skeleton className="h-[420px] w-full rounded-2xl" />
      </section>
    );
  }

  return (
    <CompanyGraph
      profile={profile}
      workspaceName={workspaceName}
      docExists={Boolean(doc)}
      canEdit={canEdit}
      busy={busy}
      error={error}
      onSaveProfile={handleSaveProfile}
      onContinueOnboarding={() => void handleContinueOnboarding()}
    />
  );
}

/** Ponto de entrada discreto na sidebar quando o onboarding do espaço está abaixo de 100%. */
export function SidebarOnboardingChip({
  bots,
  navigate,
  closeMobileSidebar,
}: {
  bots: readonly Pick<Bot, "id" | "spawnKey">[];
  navigate: (path: string) => void;
  closeMobileSidebar?: () => void;
}) {
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const meQuery = useQuery(
    queries.me?.queryOptions
      ? queries.me.queryOptions()
      : { queryKey: ["me"], queryFn: async () => ({ isSpaceOwner: true }) },
  );
  const list = queries.memory.list.queryOptions({ input: { scope: "user" } });
  const listQuery = useQuery(list);

  if (meQuery.data && !meQuery.data.isSpaceOwner) return null;
  if (listQuery.isPending || listQuery.isError) return null;
  const doc = (listQuery.data ?? NO_DOCS).find((d) => d.path === COMPANY_PROFILE_PATH);
  const profile = doc ? parseCompanyProfile(doc.content) : emptyCompanyProfile();
  const { percent } = onboardingProgress(profile);

  if (percent >= 100) return null;

  async function handleClick() {
    const botId = findPrimaryBotId(bots);
    if (!botId) return;
    closeMobileSidebar?.();
    try {
      await rpc.threads.send({
        botId,
        text: ONBOARDING_CONTINUE_PROMPT,
        clientNonce: crypto.randomUUID(),
      });
    } catch {
      // Ignora erro de rede e abre a thread do Orbe
    }
    navigate(`/app/${botId}`);
  }

  return (
    <div className="px-2.5 pb-1.5">
      <OnboardingBadge
        percent={percent}
        onClick={() => void handleClick()}
        testId="sidebar-onboarding-badge"
      />
    </div>
  );
}
