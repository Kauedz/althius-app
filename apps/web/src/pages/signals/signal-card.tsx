import type { SignalType } from "@althius/core/signal-catalog";
import { signalCollector } from "@althius/core/signal-catalog";
import { cn, RevealItem } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useLocalizedSignals } from "../../lib/signals/localized-signals";
import { ArrowHandIcon, familyIcon } from "./hand-icons";
import { CollectorBadges } from "./signal-collector";

/** The label type scale of `label-brand`, with the bone ink: label-brand's own ink is muted, which is too faint on bone. */
const BONE_LABEL =
  "font-heading text-[0.8125rem] leading-[1.125rem] font-normal uppercase tracking-[0.18em] text-bone-foreground/70";

/**
 * A card of the catalog as a data card (Manual v2.0, cap. 11): the big number is the active
 * monitors in Oswald 200, a hand-drawn icon sits 20px in the top-right corner, and the footer
 * carries the monitors and the arrow. No cover, no light following the pointer, no
 * temperature — a catalog type has no temperature; the pulse lives where there is real
 * temperature (Accounts, the account page, MySignals).
 *
 * A live signal (monitors active) stands out in bone; a dormant one stays quiet in graphite.
 * `tone` overrides that rule when a caller needs it to.
 */
export function SignalCard({
  type,
  active,
  onOpen,
  tone,
  className,
}: {
  type: SignalType;
  /** How many monitors of it are active; absent on a card that is not about monitoring. */
  active?: number;
  onOpen: (type: SignalType) => void;
  /** Bone for a live signal, graphite for a dormant one; derived from `active` when absent. */
  tone?: "bone" | "graphite";
  className?: string;
}) {
  const { t } = useLingui();
  const { localizeType } = useLocalizedSignals();
  const localized = localizeType(type);
  const Icon = familyIcon(type.familyId);
  const bone = tone === "bone" || (tone === undefined && (active ?? 0) > 0);
  return (
    <RevealItem className={cn("min-w-0", className)}>
      <article
        aria-label={localized.name}
        className={cn(
          "group/card relative flex h-full flex-col rounded-2xl border p-5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
          bone ? "border-bone bg-bone text-bone-foreground" : "border-border bg-card",
        )}
      >
        <span aria-hidden="true" className="absolute top-5 right-5 size-5">
          <Icon className="size-5" />
        </span>
        {active === undefined ? null : (
          <span className="font-heading text-[46px] leading-none font-extralight tabular-nums">
            {active}
          </span>
        )}
        <div className="flex flex-1 flex-col gap-1.5 pt-3">
          <h3 className="text-[19px] leading-snug">
            <button
              type="button"
              onClick={() => onOpen(type)}
              className="text-start after:absolute after:inset-0 focus-visible:outline-none"
            >
              {localized.name}
            </button>
          </h3>
          <p
            className={cn(
              "line-clamp-2 text-[13px] leading-relaxed",
              bone ? "text-bone-foreground/70" : "text-muted-foreground",
            )}
          >
            {localized.description}
          </p>
          {active === undefined ? null : (
            <CollectorBadges collector={signalCollector(type.id)} align="start" />
          )}
          <div
            className={cn(
              "mt-auto flex w-full items-center justify-between gap-3 border-t pt-3",
              bone ? "border-bone-foreground/15" : "border-border",
            )}
          >
            <span
              className={cn("inline-flex items-center gap-2", bone ? BONE_LABEL : "label-brand")}
            >
              {active === undefined ? null : (
                <>
                  {active > 0 ? (
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
                  ) : null}
                  {active === 1 ? t`${active} active monitor` : t`${active} active monitors`}
                </>
              )}
            </span>
            <ArrowHandIcon
              aria-hidden="true"
              className={cn(
                "size-[18px] transition-transform duration-200 ease-out-soft group-hover/card:translate-x-1 motion-reduce:transition-none",
                bone
                  ? "text-bone-foreground/70 group-hover/card:text-bone-foreground"
                  : "text-muted-foreground group-hover/card:text-foreground",
              )}
            />
          </div>
        </div>
      </article>
    </RevealItem>
  );
}
