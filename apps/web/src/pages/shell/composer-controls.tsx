import type { ApprovalMode, Bot, ThinkingLevel } from "@althius/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Brain, ChevronDown } from "lucide-react";
import { useState } from "react";
import { thinkingLevelLabel, thinkingOptionsFor } from "../../lib/model-catalog";
import { useSpaceQueries } from "../../lib/query";
import { useSpaceRpc } from "../../lib/space-rpc";

const NO_CREDENTIALS: never[] = [];
const NO_CATALOG: never[] = [];

const chip =
  "h-8 shrink-0 gap-1 rounded-full border border-border bg-transparent px-2.5 text-[13px] font-normal text-muted-foreground hover:bg-accent hover:text-foreground";

/**
 * The two settings a person changes most while chatting with a bot: whether its actions ask first, and how hard it
 * thinks. Both are the settings kept elsewhere (Settings, the bot's Advanced tab), changed from here.
 */
export function ComposerBotControls({
  bot,
  disabled,
  onSaveBot,
}: {
  bot: Bot;
  disabled?: boolean;
  onSaveBot: (patch: { thinkingLevel: ThinkingLevel | null }) => Promise<void>;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);

  const autoReview = useQuery(queries.autoReview.get.queryOptions({ input: {} })).data;
  const credentials = useQuery(queries.models.credentials.queryOptions()).data ?? NO_CREDENTIALS;
  const catalog = useQuery(queries.models.list.queryOptions()).data ?? NO_CATALOG;
  const me = useQuery(queries.me.queryOptions()).data ?? null;

  const { options, defaultLevel } = thinkingOptionsFor(
    { provider: bot.modelProvider ?? null, modelId: bot.modelId ?? null },
    me,
    catalog,
    credentials,
  );
  const level = bot.thinkingLevel ?? null;

  const modes: Array<{ mode: ApprovalMode; label: string }> = [
    { mode: "ask", label: t`Ask` },
    // Auto needs an approval model; it stays listed while chosen so the choice is visible.
    ...(autoReview?.checkerAvailable || autoReview?.mode === "auto"
      ? [{ mode: "auto" as const, label: t`Auto` }]
      : []),
    { mode: "never", label: t`Never ask` },
  ];
  const modeLabel = modes.find((entry) => entry.mode === autoReview?.mode)?.label;

  async function save(work: () => Promise<unknown>) {
    if (saving) return;
    setSaving(true);
    try {
      await work();
    } catch {
      // The control keeps showing the saved value; the settings screens report failures in words.
    } finally {
      setSaving(false);
    }
  }

  const setMode = (mode: ApprovalMode) =>
    save(async () => {
      await rpc.autoReview.set({ mode });
      await queryClient.invalidateQueries({ queryKey: queries.autoReview.key() });
    });

  const setLevel = (next: ThinkingLevel | null) => save(() => onSaveBot({ thinkingLevel: next }));

  return (
    <div className="flex min-w-0 items-center gap-1.5" data-testid="composer-bot-controls">
      {autoReview && modeLabel ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                className={chip}
                disabled={disabled || saving}
                aria-label={t`Approvals: ${modeLabel}`}
              />
            }
          >
            {modeLabel}
            <ChevronDown size={12} aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="min-w-[160px]">
            <DropdownMenuRadioGroup
              value={autoReview.mode}
              onValueChange={(value) => void setMode(value as ApprovalMode)}
            >
              {modes.map(({ mode, label }) => (
                <DropdownMenuRadioItem key={mode} value={mode}>
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {options.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                className={chip}
                disabled={disabled || saving}
                aria-label={t`Thinking: ${thinkingLevelLabel(level ?? defaultLevel)}`}
              />
            }
          >
            <Brain size={14} aria-hidden="true" />
            {thinkingLevelLabel(level ?? defaultLevel)}
            <ChevronDown size={12} aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="min-w-[160px]">
            <DropdownMenuRadioGroup
              value={level ?? ""}
              onValueChange={(value) => void setLevel((value || null) as ThinkingLevel | null)}
            >
              <DropdownMenuRadioItem value="">
                <Trans>Default ({thinkingLevelLabel(defaultLevel)})</Trans>
              </DropdownMenuRadioItem>
              {options.map((option) => (
                <DropdownMenuRadioItem key={option} value={option}>
                  {thinkingLevelLabel(option)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
