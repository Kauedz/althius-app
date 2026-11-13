import { cn } from "@althius/ui-web/lib/utils";
import { Meter as MeterPrimitive } from "@base-ui/react/meter";

/** A bar for an amount inside a known range, such as what is left of an allowance. Name it with `aria-label`. */
function Meter({ className, ...props }: MeterPrimitive.Root.Props) {
  return (
    <MeterPrimitive.Root
      data-slot="meter"
      className={cn("flex w-full flex-col gap-2", className)}
      {...props}
    />
  );
}

function MeterTrack({ className, ...props }: MeterPrimitive.Track.Props) {
  return (
    <MeterPrimitive.Track
      data-slot="meter-track"
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}
      {...props}
    />
  );
}

/** The filled part. It grows to its value on the soft easing, and holds still with reduced motion. */
function MeterIndicator({ className, ...props }: MeterPrimitive.Indicator.Props) {
  return (
    <MeterPrimitive.Indicator
      data-slot="meter-indicator"
      className={cn(
        "rounded-full bg-primary transition-[width,background-color] duration-700 ease-out-soft motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

export { Meter, MeterIndicator, MeterTrack };
