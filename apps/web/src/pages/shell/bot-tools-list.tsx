import { FLEET_TOOL_NAMES, listedBuiltinToolsByCategory } from "@althius/contracts";
import { Switch } from "@althius/ui-web";
import { useId } from "react";
import { builtinToolCategoryName, builtinToolText } from "../../lib/builtin-tool-text";
import { AGENDA_ENABLED } from "../../lib/features";

/**
 * The tools a person can switch for a bot, by category. A switch is on when the bot has the tool. The bot's own
 * plumbing and the tools the product does not offer are not listed, so what is stored for them is left as it is.
 */
export function BotToolsList({
  disabled,
  fleetManagement,
  onChange,
}: {
  disabled: readonly string[];
  /** The bots-it-manages tools are listed only for a bot that can manage bots. */
  fleetManagement: boolean;
  onChange: (next: string[]) => void;
}) {
  const ids = useId();
  const off = new Set(disabled);
  const leaveOut = [
    ...(fleetManagement ? [] : FLEET_TOOL_NAMES),
    ...(!AGENDA_ENABLED ? ["booking_calendar_list", "booking_calendar_create"] : []),
  ];
  return (
    <div className="space-y-2">
      {listedBuiltinToolsByCategory(leaveOut).map(({ category, tools }) => (
        <details key={category} className="rounded-xl border border-border/60 bg-card px-4">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-[14px]">
            <span>{builtinToolCategoryName(category)}</span>
            <span className="text-[12px] text-muted-foreground tabular-nums">
              {tools.filter((name) => !off.has(name)).length}/{tools.length}
            </span>
          </summary>
          <div className="divide-y divide-border/50 pb-1">
            {tools.map((name) => {
              const { name: label, about } = builtinToolText(name);
              const id = `${ids}-${name}`;
              return (
                <div key={name} className="flex min-h-11 items-center justify-between gap-3 py-2">
                  <label htmlFor={id} className="min-w-0 flex-1 text-sm">
                    <span className="block">{label}</span>
                    {about ? (
                      <span className="block text-xs text-muted-foreground">{about}</span>
                    ) : null}
                  </label>
                  <Switch
                    id={id}
                    checked={!off.has(name)}
                    onCheckedChange={(checked) =>
                      onChange(
                        checked ? disabled.filter((entry) => entry !== name) : [...disabled, name],
                      )
                    }
                  />
                </div>
              );
            })}
          </div>
        </details>
      ))}
    </div>
  );
}
