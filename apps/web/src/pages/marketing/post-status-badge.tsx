import type { MarketingPostPlatform, MarketingPostStatus } from "@althius/contracts";
import { Badge, BrandPulse, cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { AlertTriangle, CheckCircle2, CircleDashed, Clock, Sparkles, XCircle } from "lucide-react";
import { ConnectorMark } from "../../components/scribble/connector-mark";

export function postStatusLabel(
  status: MarketingPostStatus,
  t: ReturnType<typeof useLingui>["t"],
): string {
  switch (status) {
    case "draft":
      return t`Draft`;
    case "proposed":
      return t`Proposed`;
    case "approved":
      return t`Approved`;
    case "scheduled":
      return t`Scheduled`;
    case "publishing":
      return t`Publishing`;
    case "published":
      return t`Published`;
    case "failed":
      return t`Failed`;
    case "uncertain":
      return t`Verify status`;
    case "missed":
      return t`Missed window`;
    case "rejected":
      return t`Rejected`;
  }
}

/** Status chip with semantic token tint and icon shape (never color alone). */
export function PostStatusBadge({
  status,
  className,
}: {
  status: MarketingPostStatus;
  className?: string;
}) {
  const { t } = useLingui();
  const label = postStatusLabel(status, t);

  const meta: Record<
    MarketingPostStatus,
    { tone: string; Icon: typeof CircleDashed; pulse?: boolean }
  > = {
    draft: {
      tone: "border-border/60 bg-muted text-muted-foreground",
      Icon: CircleDashed,
    },
    proposed: {
      tone: "border-warning/30 bg-warning/12 text-warning",
      Icon: Sparkles,
    },
    approved: {
      tone: "border-primary/30 bg-primary/12 text-primary",
      Icon: CheckCircle2,
    },
    scheduled: {
      tone: "border-primary/30 bg-primary/12 text-primary",
      Icon: Clock,
    },
    publishing: {
      tone: "border-warning/30 bg-warning/12 text-warning",
      Icon: Clock,
      pulse: true,
    },
    published: {
      tone: "border-success/30 bg-success/12 text-success",
      Icon: CheckCircle2,
    },
    failed: {
      tone: "border-destructive/30 bg-destructive/12 text-destructive",
      Icon: AlertTriangle,
    },
    uncertain: {
      tone: "border-warning/30 bg-warning/12 text-warning",
      Icon: AlertTriangle,
    },
    missed: {
      tone: "border-border/60 bg-muted text-muted-foreground",
      Icon: Clock,
    },
    rejected: {
      tone: "border-destructive/30 bg-destructive/12 text-destructive",
      Icon: XCircle,
    },
  };

  const entry = meta[status];
  const Icon = entry.Icon;
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-[22px] gap-1 rounded-full px-2 text-[12px] font-normal",
        entry.tone,
        className,
      )}
    >
      {entry.pulse ? (
        <BrandPulse size="sm" label={label} />
      ) : (
        <Icon aria-hidden="true" className="size-3 shrink-0" />
      )}
      <span>{label}</span>
    </Badge>
  );
}

export function PlatformMark({
  platform,
  size = 14,
  className,
}: {
  platform: MarketingPostPlatform;
  size?: number;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex shrink-0 items-center", className)}>
      <ConnectorMark
        name={platform === "instagram" ? "Instagram" : "LinkedIn"}
        slug={platform}
        size={size}
      />
    </span>
  );
}
