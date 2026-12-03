// Copiado do OpenBot (SHA 526becc), traduzido de SolidJS para React:
// - packages/ui/src/features/sidebar/SidebarStorageCard.tsx (cartão de alerta "quase cheio" / "cheio" com anel de
//   progresso, texto, botão de ação e X para ocultar enquanto não for crítico).
// No Althius o recurso que acaba são os créditos da plataforma, não o disco: mesmo cartão, mesmos níveis.
import type { PlatformCreditsSummary } from "@althius/contracts";
import { Button, Popover, PopoverContent, PopoverTrigger } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { X } from "lucide-react";
import { useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";

export type SidebarCreditsLevel = "low" | "full";

/** Low once a tenth or less of the month's credits is left; full when none are left (OpenBot storage levels). */
export function creditsAlertLevel(
  credits: PlatformCreditsSummary | null | undefined,
): SidebarCreditsLevel | null {
  if (!credits || credits.monthlyAllowance <= 0) return null;
  if (credits.total <= 0) return "full";
  return credits.total <= credits.monthlyAllowance * 0.1 ? "low" : null;
}

const DISMISS_KEY = "althius.sidebar.creditsAlertDismissed";

/** A dismissed low alert stays hidden until the credits renew; an empty balance always shows. */
export function creditsAlertDismissed(credits: PlatformCreditsSummary, storage?: Storage): boolean {
  try {
    return (storage ?? window.localStorage).getItem(DISMISS_KEY) === credits.resetsAt;
  } catch {
    return false;
  }
}

function dismissCreditsAlert(credits: PlatformCreditsSummary): void {
  try {
    window.localStorage.setItem(DISMISS_KEY, credits.resetsAt);
  } catch {
    // Private mode: the alert just comes back next time.
  }
}

function usedRatio(credits: PlatformCreditsSummary): number {
  const total = credits.monthlyAllowance + credits.topup;
  return total > 0 ? Math.min(1, Math.max(0, (total - credits.total) / total)) : 1;
}

function Ring({ ratio, level, size }: { ratio: number; level: SidebarCreditsLevel; size: number }) {
  const stroke = 3;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} className="stroke-foreground/10" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - ratio)}
        className={level === "full" ? "stroke-destructive" : "stroke-warning"}
      />
    </svg>
  );
}

export function SidebarCreditsCard({
  credits,
  level,
  onOpenUsage,
  onDismiss,
}: {
  credits: PlatformCreditsSummary;
  level: SidebarCreditsLevel;
  onOpenUsage: () => void;
  onDismiss: () => void;
}) {
  const { t, i18n } = useLingui();
  const full = level === "full";
  const ratio = usedRatio(credits);
  const percent = new Intl.NumberFormat(i18n.locale, { style: "percent" }).format(Math.floor(ratio * 100) / 100);
  const left = new Intl.NumberFormat(i18n.locale).format(Math.max(0, credits.total));
  const date = new Intl.DateTimeFormat(i18n.locale, { day: "numeric", month: "short" }).format(
    new Date(credits.resetsAt),
  );
  return (
    <section
      className="flex w-72 flex-col gap-3 p-3"
      data-level={full ? "full" : "low"}
      data-testid="sidebar-credits-card"
      aria-labelledby="sidebar-credits-title"
    >
      <div className="flex items-start gap-3">
        <span className="relative grid size-10 flex-none place-items-center">
          <Ring ratio={ratio} level={level} size={40} />
          <span className="absolute text-[10px] font-semibold text-foreground">{percent}</span>
        </span>
        <div className="min-w-0 flex-1">
          <strong id="sidebar-credits-title" className="block text-[14px] leading-5 text-foreground">
            {full ? t`Credits used up` : t`Credits almost used up`}
          </strong>
          <p className="mt-0.5 text-[13px] leading-[18px] text-muted-foreground">
            {full
              ? t`Bots may stop until your credits renew on ${date}.`
              : t`${left} credits left. They renew on ${date}.`}
          </p>
        </div>
        {full ? null : (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t`Hide until credits run out`}
            onClick={onDismiss}
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
      <Button type="button" variant="outline" size="sm" className="w-full" onClick={onOpenUsage}>
        {t`See usage`}
      </Button>
    </section>
  );
}

/** The rail is 64px wide, so the card opens from a small ring in the rail footer. */
export function RailCreditsAlert({
  credits,
  onOpenUsage,
}: {
  credits: PlatformCreditsSummary | null | undefined;
  onOpenUsage: () => void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(() =>
    credits ? creditsAlertDismissed(credits) : false,
  );
  const level = creditsAlertLevel(credits);
  if (!credits || !level || (level === "low" && (dismissed || creditsAlertDismissed(credits))))
    return null;
  const label = level === "full" ? t`Credits used up` : t`Credits almost used up`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <IconTooltip side="inline-end" label={label}>
        <PopoverTrigger
          className="focus-brand app-no-drag relative flex size-9 items-center justify-center rounded-xl transition-colors hover:bg-foreground/[0.05]"
          aria-label={label}
          data-testid="rail-credits-alert"
        >
          <Ring ratio={usedRatio(credits)} level={level} size={22} />
        </PopoverTrigger>
      </IconTooltip>
      {open ? (
        <PopoverContent side="right" align="end" sideOffset={10} className="app-no-drag w-auto p-0">
          <SidebarCreditsCard
            credits={credits}
            level={level}
            onOpenUsage={() => {
              setOpen(false);
              onOpenUsage();
            }}
            onDismiss={() => {
              dismissCreditsAlert(credits);
              setDismissed(true);
              setOpen(false);
            }}
          />
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
