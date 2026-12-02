import { ICP_GRIFO_PATH, parseIcpGrifo } from "@althius/contracts";
import { Button, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Check, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ShellPageModuleId } from "../../lib/shell-modules";
import { useBoundSpaceId, useSpaceRpc } from "../../lib/space-rpc";
import { icpProgress } from "../memory/memory-icp-tabs";

const DISMISS_STORAGE_PREFIX = "althius:activation-checklist-dismissed:";
const CACHE_TTL_MS = 60_000;

export type ActivationStatus = {
  hasIcp: boolean;
  hasAccounts: boolean;
  hasEngagement: boolean;
  hasChannel: boolean;
};

const statusCache = new Map<string, { at: number; status: ActivationStatus }>();

export function clearActivationChecklistCache(): void {
  statusCache.clear();
}

function isDismissed(spaceKey: string): boolean {
  try {
    return localStorage.getItem(DISMISS_STORAGE_PREFIX + spaceKey) === "1";
  } catch {
    return false;
  }
}

function persistDismissed(spaceKey: string): void {
  try {
    localStorage.setItem(DISMISS_STORAGE_PREFIX + spaceKey, "1");
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

const CHECKLIST_MODULES = new Set<ShellPageModuleId>([
  "memory",
  "accounts",
  "sequences",
  "signals",
  "automations",
  "approvals",
  "hub",
]);

/**
 * Compact 4-step progressive setup bar shown only while the workspace is still being configured.
 * Disappears automatically once all 4 milestones are completed or when dismissed.
 */
export function ActivationChecklist({
  module,
  itemId,
}: {
  module: ShellPageModuleId;
  itemId?: string;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const boundSpaceId = useBoundSpaceId();
  const navigate = useNavigate();
  const spaceKey = boundSpaceId ?? "default";

  const [dismissed, setDismissed] = useState(() => isDismissed(spaceKey));
  const [status, setStatus] = useState<ActivationStatus | null>(() => {
    const cached = statusCache.get(spaceKey);
    return cached && Date.now() - cached.at < CACHE_TTL_MS ? cached.status : null;
  });

  const eligible = CHECKLIST_MODULES.has(module) && !itemId && !dismissed;

  useEffect(() => {
    setDismissed(isDismissed(spaceKey));
  }, [spaceKey]);

  useEffect(() => {
    if (!eligible) return;
    const cached = statusCache.get(spaceKey);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      setStatus(cached.status);
      return;
    }

    let cancelled = false;
    const load = async () => {
      try {
        const [docs, accounts, sequences, workflows, routines, senders] = await Promise.all([
          rpc.memory.list({ scope: "user" }).catch(() => null),
          rpc.accounts.list({}).catch(() => null),
          rpc.sequences.list({}).catch(() => null),
          rpc.automations.list({}).catch(() => null),
          rpc.routines.listSpace().catch(() => null),
          rpc.senderAccounts.list().catch(() => null),
        ]);
        if (cancelled) return;
        // If every call failed (e.g. unmocked test harness or offline error), stay silent.
        if (
          docs === null &&
          accounts === null &&
          sequences === null &&
          workflows === null &&
          routines === null &&
          senders === null
        ) {
          return;
        }
        const grifoDoc = (docs ?? []).find((doc) => doc.path === ICP_GRIFO_PATH);
        const companyDoc = (docs ?? []).find(
          (doc) => doc.path === "vault/company.md" || doc.path === "company.md",
        );
        const hasIcp =
          (grifoDoc ? icpProgress(parseIcpGrifo(grifoDoc.content)).icp.filled > 0 : false) ||
          Boolean(companyDoc && companyDoc.content.trim().length > 40);
        const hasAccounts = (accounts ?? []).length > 0;
        const hasEngagement =
          (sequences ?? []).length > 0 ||
          (workflows ?? []).length > 0 ||
          (routines ?? []).some((routine) => routine.active);
        const hasChannel = (senders ?? []).some((sender) => sender.status === "connected");

        const next: ActivationStatus = {
          hasIcp,
          hasAccounts,
          hasEngagement,
          hasChannel,
        };
        statusCache.set(spaceKey, { at: Date.now(), status: next });
        setStatus(next);
      } catch {
        // Stay hidden on unexpected fetch error.
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [eligible, rpc, spaceKey]);

  if (!eligible || !status) return null;

  const steps = [
    {
      id: "icp",
      label: t`1. Define ICP`,
      done: status.hasIcp,
      path: "/app/memoria",
    },
    {
      id: "accounts",
      label: t`2. Add accounts`,
      done: status.hasAccounts,
      path: "/app/contas?tab=discovery",
    },
    {
      id: "engage",
      label: t`3. Signals or sequence`,
      done: status.hasEngagement,
      path: "/app/sinais",
    },
    {
      id: "channel",
      label: t`4. Channel & approvals`,
      done: status.hasChannel,
      path: "/app/aprovacoes",
    },
  ];

  const completedCount = steps.filter((step) => step.done).length;
  if (completedCount === steps.length) return null;

  const nextStepId = steps.find((step) => !step.done)?.id;

  return (
    <nav
      aria-label={t`Workspace setup`}
      data-testid="activation-checklist"
      className="mx-6 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/70 bg-card/70 px-3.5 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 font-mono text-[11px] font-medium tabular-nums text-muted-foreground">
          {completedCount}/{steps.length}
        </span>
        {steps.map((step) => {
          const isNext = step.id === nextStepId;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => navigate(step.path)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors",
                step.done
                  ? "border-transparent bg-muted/50 text-muted-foreground line-through hover:bg-muted"
                  : isNext
                    ? "border-foreground/30 bg-background font-medium text-foreground hover:bg-muted/60"
                    : "border-border/70 bg-transparent text-muted-foreground hover:border-border hover:text-foreground",
              )}
            >
              {step.done ? <Check className="size-3 text-success" aria-hidden="true" /> : null}
              <span>{step.label}</span>
            </button>
          );
        })}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={t`Dismiss setup checklist`}
        onClick={() => {
          persistDismissed(spaceKey);
          setDismissed(true);
        }}
        className="text-muted-foreground hover:text-foreground"
      >
        <X className="size-3.5" aria-hidden="true" />
      </Button>
    </nav>
  );
}
