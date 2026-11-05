import type { SignalType } from "@althius/core/signal-catalog";
import { SIGNAL_NICHES, signalCollector } from "@althius/core/signal-catalog";
import { cn } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  History,
  Landmark,
  Megaphone,
  Newspaper,
  Radar,
  Scale,
  Ship,
  Star,
  UserRoundPlus,
  Wheat,
  Zap,
} from "lucide-react";
import { CollectorBadges } from "./signal-collector";
import { SignalCover } from "./signal-cover";

const FAMILY_ICONS: Record<string, LucideIcon> = {
  "vagas-e-equipes": BriefcaseBusiness,
  "movimentacao-profissional": UserRoundPlus,
  anuncios: Megaphone,
  "presenca-publica": Newspaper,
  "reputacao-e-concorrencia": Star,
  "expansao-e-registros": Building2,
  "capital-e-financas": Landmark,
  "comercio-exterior": Ship,
  regulacao: Scale,
  energia: Zap,
  agro: Wheat,
  "historico-comercial": History,
};

export const familyIcon = (familyId: string): LucideIcon => FAMILY_ICONS[familyId] ?? Radar;

/** What a signal's card says about the niches: all of them, or the first two and how many more. */
function useNicheLabels(type: SignalType): { shown: string[]; more: number } {
  const { t } = useLingui();
  const names =
    type.nicheIds.length === SIGNAL_NICHES.length
      ? [t`All niches`]
      : type.nicheIds.map((id) => SIGNAL_NICHES.find((niche) => niche.id === id)?.name ?? id);
  return { shown: names.slice(0, 2), more: names.length - 2 };
}

const CHIP =
  "rounded-full border border-border px-2 py-0.5 text-caption tracking-wide text-muted-foreground uppercase";

/**
 * A card of the catalog: its cover, name, phrase, niches and how many monitors are active. The name is the button
 * and stretches over the whole card, so a click anywhere opens the signal.
 */
export function SignalCard({
  type,
  active,
  onOpen,
  className,
}: {
  type: SignalType;
  active: number;
  onOpen: (type: SignalType) => void;
  className?: string;
}) {
  const { t } = useLingui();
  const Icon = familyIcon(type.familyId);
  const { shown, more } = useNicheLabels(type);
  return (
    <li className={cn("min-w-0", className)}>
      <article
        aria-label={type.name}
        className="relative flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
      >
        <SignalCover id={type.id} className="flex aspect-[2/1] w-full items-start justify-end p-3">
          <span
            aria-hidden="true"
            className="grid size-8 place-items-center rounded-full bg-background/60 text-foreground backdrop-blur-sm"
          >
            <Icon strokeWidth={1.8} className="size-4" />
          </span>
        </SignalCover>
        <div className="flex flex-1 flex-col items-center gap-2 p-4 text-center">
          <h3 className="text-base leading-snug font-normal">
            <button
              type="button"
              onClick={() => onOpen(type)}
              className="after:absolute after:inset-0 focus-visible:outline-none"
            >
              {type.name}
            </button>
          </h3>
          <p className="line-clamp-2 text-sm text-muted-foreground">{type.description}</p>
          <div className="flex flex-wrap justify-center gap-1.5">
            {shown.map((name) => (
              <span key={name} className={CHIP}>
                {name}
              </span>
            ))}
            {more > 0 ? <span className={CHIP}>+{more}</span> : null}
          </div>
          <CollectorBadges collector={signalCollector(type.id)} />
          <div className="mt-auto flex w-full items-end justify-between gap-3 pt-2">
            <span className="inline-flex items-center gap-2 text-label tracking-wide uppercase">
              {active > 0 ? (
                <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
              ) : null}
              {active === 1 ? t`${active} active monitor` : t`${active} active monitors`}
            </span>
            <span
              aria-hidden="true"
              className="grid size-8 place-items-center rounded-full border border-primary/60 text-primary"
            >
              <ArrowRight strokeWidth={1.8} className="size-4" />
            </span>
          </div>
        </div>
      </article>
    </li>
  );
}
