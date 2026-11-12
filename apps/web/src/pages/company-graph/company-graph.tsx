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
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSpaceQueries } from "../../lib/query";
import { useSpaceRpc } from "../../lib/space-rpc";
import { CompanyGraphPanel, useCategoryLabels } from "./company-graph-panel";
import type { GraphNodeCategory } from "./layout";
import { CATEGORY_COLOR_CLASS, computeCompanyGraphLayout, curvedEdgePath } from "./layout";
import { ScribbleDot } from "./scribble-dot";

export const ONBOARDING_CONTINUE_PROMPT = "Quero continuar o onboarding.";
const MEMORY_REVISION_CONFLICT_ERROR = "memory_revision_conflict";

const MIN_ZOOM = 50;
const MAX_ZOOM = 200;
const ZOOM_STEP = 10;

export function clampGraphZoom(value: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(value)));
}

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
  const [zoom, setZoom] = useState(100);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  // 100% é o grafo inteiro encaixado na área visível; o zoom parte daí.
  const viewportRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const measure = () => {
      const { clientWidth, clientHeight } = element;
      if (clientWidth === 0 || clientHeight === 0) return;
      setFit(Math.min(1, clientWidth / layout.width, clientHeight / layout.height));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [layout.width, layout.height]);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
    };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    setPan({
      x: drag.originX + (e.clientX - drag.startX),
      y: drag.originY + (e.clientY - drag.startY),
    });
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  }

  function handleWheel(e: React.WheelEvent<HTMLDivElement>) {
    e.preventDefault();
    const delta = e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP;
    setZoom((current) => clampGraphZoom(current + delta));
  }

  return (
    <section data-testid="company-graph-section" className="@container">
      <div className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card @5xl:flex-row">
        {/* Área do Grafo */}
        <div
          ref={viewportRef}
          data-testid="company-graph-viewport"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          className="relative flex h-[440px] flex-1 items-center justify-center overflow-hidden bg-muted/30 select-none @5xl:h-[500px]"
        >
          {/* Grade discreta de pontos no fundo */}
          <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
            <defs>
              <pattern id={patternId} width="18" height="18" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="1" className="fill-muted-foreground/25" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${patternId})`} />
          </svg>

          {/* Plano transformável (pan + zoom) */}
          <div
            data-testid="company-graph-plane"
            style={{
              width: `${layout.width}px`,
              height: `${layout.height}px`,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${(fit * zoom) / 100})`,
              transformOrigin: "center center",
            }}
            className="relative shrink-0"
          >
            {/* Arestas do grafo em SVG */}
            <svg
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              className="pointer-events-none absolute inset-0 size-full overflow-visible"
              aria-hidden="true"
            >
              {/* Curvas que saem e chegam na horizontal: do nó central às categorias e destas aos itens */}
              {layout.categories.map((cat) => (
                <path
                  key={`edge-cat-${cat.id}`}
                  data-testid={`graph-edge-category-${cat.id}`}
                  d={curvedEdgePath(layout.center.x, layout.center.y, cat.x, cat.y)}
                  fill="none"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  className="stroke-muted-foreground/45"
                />
              ))}
              {layout.leaves.map((leaf) => (
                <path
                  key={`edge-leaf-${leaf.id}`}
                  data-testid={`graph-edge-leaf-${leaf.id}`}
                  d={curvedEdgePath(leaf.fromX, leaf.fromY, leaf.x, leaf.y)}
                  fill="none"
                  strokeWidth={1}
                  strokeLinecap="round"
                  className="stroke-border"
                />
              ))}
            </svg>

            {/* Folhas (itens) */}
            {layout.leaves.map((leaf) => (
              <Tooltip key={leaf.id}>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      data-testid={`graph-leaf-${leaf.id}`}
                      aria-label={leaf.fullText}
                      onClick={() => setSelectedCategory(leaf.category)}
                      style={{
                        left: `${leaf.x}px`,
                        top: `${leaf.y}px`,
                        transform: "translate(-50%, -50%)",
                      }}
                      className={cn(
                        "absolute z-10 inline-flex max-w-[185px] items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] text-muted-foreground transition-colors duration-150 hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        selectedCategory === leaf.category && "border-ring/60",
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

            {/* Nós de categoria */}
            {layout.categories.map((cat) => {
              const catLabel = labels[cat.id];
              const isSelected = selectedCategory === cat.id;
              const accessibleLabel = cat.isList ? `${catLabel} ${cat.count}` : catLabel;

              return (
                <button
                  key={cat.id}
                  type="button"
                  data-testid={`graph-category-${cat.id}`}
                  aria-label={accessibleLabel}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedCategory(cat.id)}
                  style={{
                    left: `${cat.x}px`,
                    top: `${cat.y}px`,
                    transform: "translate(-50%, -50%)",
                  }}
                  className={cn(
                    "absolute z-20 inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1 text-xs font-medium text-foreground transition-colors duration-150 hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    isSelected && "ring-2 ring-ring",
                  )}
                >
                  <ScribbleDot
                    className={cn("size-2.5 shrink-0 fill-current", CATEGORY_COLOR_CLASS[cat.id])}
                    seed={cat.id}
                  />
                  <span>{catLabel}</span>
                  {cat.isList ? (
                    <sup
                      data-testid={`graph-category-count-${cat.id}`}
                      className="ms-0.5 text-[10px] font-normal text-muted-foreground tabular-nums"
                    >
                      {cat.count}
                    </sup>
                  ) : null}
                </button>
              );
            })}

            {/* Nó central (empresa) */}
            <button
              type="button"
              data-testid="graph-center-node"
              aria-label={companyName}
              aria-pressed={selectedCategory === null}
              onClick={() => setSelectedCategory(null)}
              style={{
                left: `${layout.center.x}px`,
                top: `${layout.center.y}px`,
                transform: "translate(-50%, -50%)",
              }}
              className={cn(
                "absolute z-30 inline-flex items-center gap-2 rounded-2xl bg-foreground px-4 py-2 text-sm font-medium text-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                selectedCategory === null && "ring-2 ring-ring/60",
              )}
            >
              <ScribbleDot className="size-3.5 shrink-0 fill-current" />
              <span className="max-w-[184px] truncate">{companyName}</span>
            </button>
          </div>

          {progress.percent < 100 ? (
            <div className="absolute start-4 top-4 z-30">
              <OnboardingBadge percent={progress.percent} onClick={onContinueOnboarding} />
            </div>
          ) : null}

          {/* Controle de zoom no canto inferior direito */}
          <div
            data-testid="graph-zoom-controls"
            className=" absolute end-4 bottom-4 z-30 inline-flex items-center rounded-xl border border-border bg-card shadow-xs"
          >
            <button
              type="button"
              data-testid="graph-zoom-out"
              aria-label={t`Zoom out`}
              disabled={zoom <= MIN_ZOOM}
              onClick={() => setZoom((z) => clampGraphZoom(z - ZOOM_STEP))}
              className="px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40"
            >
              −
            </button>
            <span
              data-testid="graph-zoom-value"
              className="min-w-[48px] border-x border-border px-2 py-1.5 text-center text-xs font-medium text-foreground tabular-nums"
            >
              {zoom}%
            </span>
            <button
              type="button"
              data-testid="graph-zoom-in"
              aria-label={t`Zoom in`}
              disabled={zoom >= MAX_ZOOM}
              onClick={() => setZoom((z) => clampGraphZoom(z + ZOOM_STEP))}
              className="px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40"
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
  viewerRole?: "owner" | "admin" | "member";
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
        yourRole?: "owner" | "admin" | "member";
      }>(queries.spaces.members.list.queryKey())
    : undefined;
  const effectiveRole: "owner" | "admin" | "member" =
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
