import type { SignalType } from "@althius/core/signal-catalog";
import { signalCollector } from "@althius/core/signal-catalog";
import { cn, RevealItem, SpotlightCard } from "@althius/ui-web";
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
import { SignalPattern } from "./signal-pattern";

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
 * and stretches over the whole card, so a click anywhere opens the signal. A light follows the pointer over it, and it
 * comes in with the rest of its section.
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
  return (
    <RevealItem className={cn("min-w-0", className)}>
      <SpotlightCard
        spotlightSize={260}
        intensity={0.12}
        className="group/card h-full rounded-xl has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
      >
        <article
          aria-label={localized.name}
          className="relative flex h-full flex-col overflow-hidden rounded-xl"
        >
          <SignalPattern
            familyId={type.familyId}
            className="aspect-[5/2] w-full rounded-t-[inherit]"
          >
            <span
              aria-hidden="true"
              className="grid size-8 place-items-center rounded-full bg-background/80 text-foreground ring-1 ring-border backdrop-blur-sm"
            >
              <Icon strokeWidth={1.6} className="size-4" />
            </span>
          </SignalPattern>
          <div className="flex flex-1 flex-col gap-1.5 p-4">
            <h3 className="text-[15px] leading-snug font-medium text-foreground">
              <button
                type="button"
                onClick={() => onOpen(type)}
                className="text-start after:absolute after:inset-0 focus-visible:outline-none"
              >
                {localized.name}
              </button>
            </h3>
            <p className="line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
              {localized.description}
            </p>
            {active === undefined ? null : (
              <CollectorBadges collector={signalCollector(type.id)} align="start" />
            )}
            <div className="mt-auto flex w-full items-center justify-between gap-3 pt-3">
              <span className="inline-flex items-center gap-2 text-label text-muted-foreground">
                {active === undefined ? null : (
                  <>
                    {active > 0 ? (
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
                    ) : null}
                    {active === 1 ? t`${active} active monitor` : t`${active} active monitors`}
                  </>
                )}
              </span>
              <ArrowRight
                aria-hidden="true"
                strokeWidth={1.6}
                className="size-4 text-muted-foreground transition-transform duration-200 ease-out-soft group-hover/card:translate-x-1 group-hover/card:text-foreground motion-reduce:transition-none"
              />
            </div>
          </div>
        </article>
      </SpotlightCard>
    </RevealItem>
  );
}
