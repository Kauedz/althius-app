import { cn } from "@althius/ui-web/lib/utils";
import { SignalPulse } from "../../signal-pulse.js";

/**
 * Loading is the brand pulse (Manual v2.0, cap. 09/11), never a generic spinner: a hot pink
 * pulse in the caller's size (16px by default), with the loading text beside it. The caller's
 * size class sizes the slot; the pulse fills it.
 */
function Spinner({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn("inline-flex size-4 shrink-0", className)}
      {...props}
    >
      <SignalPulse className="size-full" />
    </span>
  );
}

export { Spinner };
