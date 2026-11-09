import { isPrimaryBot } from "@althius/contracts";
import { Switch } from "@althius/ui-web";
import { Trans } from "@lingui/react/macro";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useSpaceQueries } from "../lib/query";
import { rpc } from "../lib/rpc";
import { planUpkeep, UPKEEP_ROUTINE_NAME, upkeepRoutineInput } from "../lib/upkeep-routine";

const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo";

/** Turns the weekly memory upkeep on or off: a routine of the main bot, made the first time it is switched on. */
export function MemoryUpkeepSwitch() {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const me = useQuery(
    queries.me?.queryOptions
      ? queries.me.queryOptions()
      : { queryKey: ["me"], queryFn: async () => ({ isSpaceOwner: true }) },
  );
  const isSpaceOwner = Boolean(me.data?.isSpaceOwner);
  const labelId = useId();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const bots = useQuery(queries.bots.list.queryOptions());
  const main = (bots.data ?? []).find((bot) => isPrimaryBot(bot));
  const routines = useQuery({
    ...queries.routines.list.queryOptions({ input: { botId: main?.id ?? "" } }),
    enabled: Boolean(main),
  });
  if (!main) return null;
  const routine = (routines.data ?? []).find((item) => item.name === UPKEEP_ROUTINE_NAME);

  async function set(wantActive: boolean) {
    if (busy) return;
    const plan = planUpkeep(
      {
        botId: main?.id,
        ...(routine ? { routine: { id: routine.id, active: routine.active } } : {}),
      },
      wantActive,
    );
    if (plan.kind === "none") return;
    setBusy(true);
    setFailed(false);
    try {
      if (plan.kind === "create") {
        await rpc.routines.create(upkeepRoutineInput(plan.botId, timezone()));
      } else {
        await rpc.routines.update({ routineId: plan.routineId, active: plan.active });
      }
      await queryClient.invalidateQueries({ queryKey: queries.routines.list.key() });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1 rounded-xl border border-border px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <span id={labelId} className="text-[14px]">
          <Trans>Weekly upkeep</Trans>
        </span>
        <Switch
          aria-labelledby={labelId}
          checked={Boolean(routine?.active)}
          disabled={busy || !isSpaceOwner}
          onCheckedChange={(checked) => void set(checked)}
        />
      </div>
      {failed ? (
        <p role="alert" className="text-[12.5px] text-destructive">
          <Trans>Could not save</Trans>
        </p>
      ) : null}
    </div>
  );
}
