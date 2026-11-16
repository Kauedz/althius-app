import type { SignalType } from "@althius/core/signal-catalog";
import { signalCollector } from "@althius/core/signal-catalog";
import { cn, usePointerSpotlight } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  BriefcaseBusiness,
  Building2,
  History,
  Newspaper,
  Radar,
  Star,
} from "lucide-react";
import { useLocalizedSignals } from "../../lib/signals/localized-signals";
import { CollectorBadges } from "./signal-collector";
import { SignalCover } from "./signal-cover";

const FAMILY_ICONS: Record<string, LucideIcon> = {
  "pessoas-e-equipes": BriefcaseBusiness,
  "noticias-e-presenca": Newspaper,
  "reputacao-e-mercado": Star,
  "registros-e-contratos": Building2,
  "relacionamento-e-testes": History,
};

export const familyIcon = (familyId: string): LucideIcon => FAMILY_ICONS[familyId] ?? Radar;

/**
 * A card of the catalog: its cover, name, phrase and how many monitors are active. The name is the button
 * and stretches over the whole card, so a click anywhere opens the signal.
 */
export function SignalCard({
  type,
  active,
  onOpen,
  className,
}: {
  type: SignalType;
  /** How many monitors of it are active; absent on a card that is not about monitoring. */
  active?: number;
  onOpen: (type: SignalType) => void;
  className?: string;
}) {
  const { t } = useLingui();
  const { localizeType } = useLocalizedSignals();
  const localized = localizeType(type);
  const Icon = familyIcon(type.familyId);
  const spotlight = usePointerSpotlight<HTMLElement>();
  return (
    <li className={cn("min-w-0", className)}>
      <article
        aria-label={localized.name}
        {...spotlight}
        className="group/card ui-spotlight-card relative flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card transition-colors duration-150 ease-out-soft hover:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
      >
        <SignalCover
          id={type.id}
          className="flex aspect-[2/1] w-full items-start justify-end rounded-t-[inherit] p-3"
        >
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
              {localized.name}
            </button>
          </h3>
          <p className="line-clamp-2 text-sm text-muted-foreground">{localized.description}</p>
          {active === undefined ? null : <CollectorBadges collector={signalCollector(type.id)} />}
          <div className="mt-auto flex w-full items-end justify-between gap-3 pt-2">
            <span className="inline-flex items-center gap-2 text-label tracking-wide uppercase">
              {active === undefined ? null : (
                <>
                  {active > 0 ? (
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
                  ) : null}
                  {active === 1 ? t`${active} active monitor` : t`${active} active monitors`}
                </>
              )}
            </span>
            <span
              aria-hidden="true"
              className="grid size-8 place-items-center rounded-full border border-primary/60 text-primary transition-transform duration-150 ease-out-soft group-hover/card:translate-x-0.5 motion-reduce:transition-none"
            >
              <ArrowRight strokeWidth={1.8} className="size-4" />
            </span>
          </div>
        </div>
      </article>
    </li>
  );
}
