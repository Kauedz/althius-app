import type { MarketingPostPlatform, MarketingPostStatus } from "@althius/contracts";
import { Badge, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Clock,
  Loader2,
  Sparkles,
  XCircle,
} from "lucide-react";

/** Status chip with both an icon shape and semantic token colors (never color alone). */
export function PostStatusBadge({
  status,
  className,
}: {
  status: MarketingPostStatus;
  className?: string;
}) {
  const { t } = useLingui();

  const meta: Record<
    MarketingPostStatus,
    { label: string; tone: string; Icon: typeof CircleDashed; spin?: boolean }
  > = {
    draft: {
      label: t`Draft`,
      tone: "border-border bg-muted/60 text-muted-foreground",
      Icon: CircleDashed,
    },
    proposed: {
      label: t`Proposed`,
      tone: "border-warning/40 bg-warning/10 text-warning",
      Icon: Sparkles,
    },
    approved: {
      label: t`Approved`,
      tone: "border-primary/40 bg-primary/10 text-primary",
      Icon: CheckCircle2,
    },
    scheduled: {
      label: t`Scheduled`,
      tone: "border-primary/40 bg-primary/10 text-primary",
      Icon: Clock,
    },
    publishing: {
      label: t`Publishing`,
      tone: "border-warning/40 bg-warning/10 text-warning",
      Icon: Loader2,
      spin: true,
    },
    published: {
      label: t`Published`,
      tone: "border-success/40 bg-success/10 text-success",
      Icon: CheckCircle2,
    },
    failed: {
      label: t`Failed`,
      tone: "border-destructive/40 bg-destructive/10 text-destructive",
      Icon: AlertTriangle,
    },
    uncertain: {
      label: t`Verify status`,
      tone: "border-warning/40 bg-warning/10 text-warning",
      Icon: AlertTriangle,
    },
    missed: {
      label: t`Missed window`,
      tone: "border-muted-foreground/40 bg-muted text-muted-foreground",
      Icon: Clock,
    },
    rejected: {
      label: t`Rejected`,
      tone: "border-destructive/30 bg-destructive/10 text-destructive",
      Icon: XCircle,
    },
  };

  const entry = meta[status];
  const Icon = entry.Icon;
  return (
    <Badge variant="outline" className={cn("gap-1 font-normal", entry.tone, className)}>
      <Icon aria-hidden="true" className={cn("size-3 shrink-0", entry.spin && "animate-spin")} />
      <span>{entry.label}</span>
    </Badge>
  );
}

export function PlatformMark({
  platform,
  className,
}: {
  platform: MarketingPostPlatform;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-4 items-center rounded border border-border bg-muted px-1 text-[10px] font-semibold uppercase tracking-wide text-foreground",
        className,
      )}
    >
      {platform === "instagram" ? "IG" : "LI"}
    </span>
  );
}
