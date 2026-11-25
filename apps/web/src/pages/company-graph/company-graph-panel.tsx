import type { CompanyListNode, CompanyProfile, OnboardingProgress } from "@althius/contracts";
import { parseCompanyProfileItem } from "@althius/contracts";
import { Button, cn, Input } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { GraphNodeCategory } from "./layout";
import { CATEGORY_COLOR_CLASS, formatProfileItemText, isListCategory } from "./layout";
import { ScribbleDot } from "./scribble-dot";

export function useCategoryLabels() {
  const { t } = useLingui();
  const labels: Record<GraphNodeCategory, string> = {
    icp: t`ICP`,
    persona: t`Persona`,
    product: t`Product`,
    pains: t`Pains`,
    out_of_target: t`Out of target`,
    ideal_companies: t`Ideal companies`,
    buying_process: t`Processo de compra`,
    complexity_matrix: t`Matriz de complexidade`,
    sector: t`Sector`,
    website: t`Website`,
  };
  const descriptions: Record<GraphNodeCategory, string> = {
    icp: t`Ideal customer profile criteria.`,
    persona: t`Buying committee roles and priorities.`,
    product: t`What the company sells.`,
    pains: t`Problems faced before buying.`,
    out_of_target: t`Accounts outside the target profile.`,
    ideal_companies: t`Companies you won, and what they have in common.`,
    buying_process: t`Etapas e critérios do primeiro contato até a decisão de compra.`,
    complexity_matrix: t`Fatores que facilitam ou dificultam fechar o negócio.`,
    sector: t`Industry and market segment.`,
    website: t`Company website.`,
  };
  return { labels, descriptions };
}

export function CompanyGraphPanel({
  profile,
  companyName,
  selectedCategory,
  canEdit: canEditProfile,
  busy,
  docExists,
  progress,
  error,
  onSaveProfile,
  onContinueOnboarding,
}: {
  profile: CompanyProfile;
  companyName: string;
  selectedCategory: GraphNodeCategory | null;
  canEdit: boolean;
  busy: boolean;
  docExists: boolean;
  progress: OnboardingProgress;
  error?: string | null;
  onSaveProfile: (next: CompanyProfile) => Promise<boolean>;
  onContinueOnboarding?: () => void;
}) {
  const { t } = useLingui();
  const { labels, descriptions } = useCategoryLabels();
  // The ideal companies are rebuilt from the won accounts, so a typed change would not last.
  const canEdit = canEditProfile && selectedCategory !== "ideal_companies";

  const [newItemText, setNewItemText] = useState("");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");
  const [singleValueDraft, setSingleValueDraft] = useState("");

  useEffect(() => {
    setNewItemText("");
    setEditingIndex(null);
    setEditingText("");
    if (selectedCategory === "website") {
      setSingleValueDraft(profile.website ?? "");
    } else if (selectedCategory === "sector") {
      setSingleValueDraft(profile.sector ?? "");
    } else {
      setSingleValueDraft("");
    }
  }, [selectedCategory, profile.website, profile.sector]);

  // Painel do nó central quando nenhuma categoria está selecionada
  if (selectedCategory === null) {
    return (
      <aside
        data-testid="company-graph-panel"
        aria-label={companyName}
        className="flex w-full flex-col border-t border-border bg-card p-5 @5xl:w-[300px] @5xl:shrink-0 @5xl:border-s @5xl:border-t-0"
      >
        <div className="flex items-center gap-2">
          <ScribbleDot className="size-3.5 shrink-0 fill-current text-foreground" seed="center" />
          <h4 className="truncate text-[15px] font-medium text-foreground">{companyName}</h4>
        </div>

        <p className="mt-1.5 text-[13px] text-muted-foreground">
          <Trans>Onboarding {progress.percent}%</Trans>
        </p>

        {error ? <p className="mt-2 text-[13px] text-destructive">{error}</p> : null}

        {!docExists || progress.percent < 100 ? (
          <div className="mt-4">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={onContinueOnboarding}
              data-testid="continue-onboarding-button"
            >
              {!docExists ? <Trans>Start with Orbe</Trans> : <Trans>Continue with Orbe</Trans>}
            </Button>
          </div>
        ) : null}

        {docExists ? (
          <div className="mt-4 space-y-2">
            {profile.website ? (
              <div className="flex items-start gap-2.5 rounded-xl bg-muted p-3 text-[13px] text-foreground">
                <ScribbleDot
                  className={cn(
                    "mt-1 size-2.5 shrink-0 fill-current",
                    CATEGORY_COLOR_CLASS.website,
                  )}
                />
                <span className="min-w-0 flex-1 break-all">{profile.website}</span>
              </div>
            ) : null}
            {profile.sector ? (
              <div className="flex items-start gap-2.5 rounded-xl bg-muted p-3 text-[13px] text-foreground">
                <ScribbleDot
                  className={cn("mt-1 size-2.5 shrink-0 fill-current", CATEGORY_COLOR_CLASS.sector)}
                />
                <span className="min-w-0 flex-1 break-words">{profile.sector}</span>
              </div>
            ) : null}
          </div>
        ) : null}
      </aside>
    );
  }

  const colorClass = CATEGORY_COLOR_CLASS[selectedCategory];
  const categoryTitle = labels[selectedCategory];
  const categoryDescription = descriptions[selectedCategory];

  // Painel de nó de valor único (Website ou Setor)
  if (!isListCategory(selectedCategory)) {
    const currentValue =
      selectedCategory === "website" ? (profile.website ?? "") : (profile.sector ?? "");

    async function handleSaveSingle(e: React.FormEvent) {
      e.preventDefault();
      if (!canEdit || busy) return;
      const trimmed = singleValueDraft.trim();
      const next: CompanyProfile = {
        ...profile,
        name: profile.name ?? companyName,
        ...(selectedCategory === "website"
          ? { website: trimmed || undefined }
          : { sector: trimmed || undefined }),
      };
      await onSaveProfile(next);
    }

    return (
      <aside
        data-testid="company-graph-panel"
        aria-label={categoryTitle}
        className="flex w-full flex-col border-t border-border bg-card p-5 @5xl:w-[300px] @5xl:shrink-0 @5xl:border-s @5xl:border-t-0"
      >
        <div className="flex items-center gap-2">
          <ScribbleDot className={cn("size-3.5 shrink-0 fill-current", colorClass)} />
          <h4 className="text-[15px] font-medium text-foreground">{categoryTitle}</h4>
        </div>
        <p className="mt-1.5 text-[13px] text-muted-foreground">{categoryDescription}</p>

        {error ? <p className="mt-2 text-[13px] text-destructive">{error}</p> : null}

        {canEdit ? (
          <form onSubmit={(e) => void handleSaveSingle(e)} className="mt-4 space-y-2.5">
            <Input
              aria-label={categoryTitle}
              value={singleValueDraft}
              disabled={busy}
              onChange={(e) => setSingleValueDraft(e.target.value)}
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              disabled={busy || singleValueDraft.trim() === currentValue.trim()}
            >
              <Trans>Save</Trans>
            </Button>
          </form>
        ) : currentValue ? (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-muted p-3.5 text-[13px] leading-relaxed text-foreground">
            <ScribbleDot className={cn("mt-1 size-2.5 shrink-0 fill-current", colorClass)} />
            <span className="min-w-0 flex-1 break-words">{currentValue}</span>
          </div>
        ) : null}
      </aside>
    );
  }

  // Painel de nó de lista (ICP, Persona, Produto, Dores, Fora do alvo)
  const listNode: CompanyListNode = selectedCategory;
  const items = profile.nodes[listNode] ?? [];
  const countLabel = items.length === 1 ? t`1 item.` : t`${items.length} items.`;

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || busy) return;
    const raw = newItemText.trim().replace(/^-\s*/, "");
    const parsed = parseCompanyProfileItem(raw);
    if (!parsed) return;
    const next: CompanyProfile = {
      ...profile,
      name: profile.name ?? companyName,
      nodes: {
        ...profile.nodes,
        [listNode]: [...items, parsed],
      },
    };
    const ok = await onSaveProfile(next);
    if (ok) {
      setNewItemText("");
    }
  }

  async function handleSaveEdit(index: number) {
    if (!canEdit || busy) return;
    const raw = editingText.trim().replace(/^-\s*/, "");
    const parsed = parseCompanyProfileItem(raw);
    if (!parsed) return;
    const nextList = items.map((item, idx) => (idx === index ? parsed : item));
    const next: CompanyProfile = {
      ...profile,
      name: profile.name ?? companyName,
      nodes: {
        ...profile.nodes,
        [listNode]: nextList,
      },
    };
    const ok = await onSaveProfile(next);
    if (ok) {
      setEditingIndex(null);
      setEditingText("");
    }
  }

  async function handleRemoveItem(index: number) {
    if (!canEdit || busy) return;
    const nextList = items.filter((_, idx) => idx !== index);
    const next: CompanyProfile = {
      ...profile,
      name: profile.name ?? companyName,
      nodes: {
        ...profile.nodes,
        [listNode]: nextList,
      },
    };
    await onSaveProfile(next);
  }

  return (
    <aside
      data-testid="company-graph-panel"
      aria-label={categoryTitle}
      className="flex max-h-[520px] w-full flex-col border-t border-border bg-card p-5 @5xl:w-[300px] @5xl:shrink-0 @5xl:border-s @5xl:border-t-0"
    >
      <div className="flex items-center gap-2">
        <ScribbleDot
          className={cn("size-3.5 shrink-0 fill-current", colorClass)}
          seed={colorClass}
        />
        <h4 className="text-[15px] font-medium text-foreground">{categoryTitle}</h4>
      </div>

      <p className="mt-1.5 text-[13px] text-muted-foreground">
        {countLabel} {categoryDescription}
      </p>

      {error ? <p className="mt-2 text-[13px] text-destructive">{error}</p> : null}

      <div className="rk-scroll mt-4 min-h-0 flex-1 space-y-2.5 overflow-y-auto pe-1">
        {items.map((item, idx) => {
          const fullText = formatProfileItemText(item);
          const isEditing = editingIndex === idx && canEdit;

          if (isEditing) {
            return (
              <div key={`${listNode}-${idx}`} className="space-y-2 rounded-xl bg-muted p-3">
                <Input
                  aria-label={t`Edit`}
                  value={editingText}
                  disabled={busy}
                  onChange={(e) => setEditingText(e.target.value)}
                />
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy || !editingText.trim()}
                    onClick={() => void handleSaveEdit(idx)}
                  >
                    <Trans>Save</Trans>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setEditingIndex(null);
                      setEditingText("");
                    }}
                  >
                    <Trans>Cancel</Trans>
                  </Button>
                </div>
              </div>
            );
          }

          return (
            <div
              key={`${listNode}-${idx}`}
              data-testid={`graph-panel-item-${listNode}-${idx}`}
              className="group flex items-start gap-2.5 rounded-xl bg-muted p-3.5 text-[13px] leading-relaxed text-foreground"
            >
              <ScribbleDot className={cn("mt-1 size-2.5 shrink-0 fill-current", colorClass)} />
              <span className="min-w-0 flex-1 break-words">{fullText}</span>
              {canEdit ? (
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t`Edit`}
                    disabled={busy}
                    onClick={() => {
                      setEditingIndex(idx);
                      setEditingText(fullText);
                    }}
                  >
                    <Pencil className="size-3.5 text-muted-foreground" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t`Delete`}
                    disabled={busy}
                    onClick={() => void handleRemoveItem(idx)}
                  >
                    <Trash2 className="size-3.5 text-muted-foreground" />
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {canEdit ? (
        <form onSubmit={(e) => void handleAddItem(e)} className="mt-3 flex items-center gap-2 pt-1">
          <Input
            aria-label={categoryTitle}
            value={newItemText}
            disabled={busy}
            onChange={(e) => setNewItemText(e.target.value)}
            className="min-w-0 flex-1"
          />
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            disabled={busy || !newItemText.trim()}
            className="shrink-0 gap-1"
          >
            <Plus className="size-3.5" />
            <Trans>Add</Trans>
          </Button>
        </form>
      ) : null}
    </aside>
  );
}
