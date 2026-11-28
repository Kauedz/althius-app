import { ROUTINE_MENTION_BATCH_MAX } from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";
import type { SignalSchedule } from "./signal-schedule";
import { signalScheduleCron } from "./signal-schedule";

/** A signal monitor is a scheduled routine of a bot whose name starts like this. */
export const SIGNAL_ROUTINE_PREFIX = "Signal · ";

export interface SignalMonitor {
  routineId: string;
  /** The signal's name, without the prefix. */
  name: string;
  botName: string;
  active: boolean;
  nextRunAt: string | null;
  /** The routine's first schedule, as a cron. */
  cron: string;
}

/** Puts a signal run on a bot's routines, on the schedule the person chose. */
export async function createSignalRoutine(input: {
  botId: string;
  name: string;
  prompt: string;
  agentContext?: string | undefined;
  schedule: SignalSchedule;
}): Promise<void> {
  await rpc.routines.create({
    botId: input.botId,
    name: `${SIGNAL_ROUTINE_PREFIX}${input.name}`,
    prompt: input.prompt,
    ...(input.agentContext?.trim() ? { agentContext: input.agentContext.trim() } : {}),
    crons: [signalScheduleCron(input.schedule)],
    timezone: timezone(),
    active: true,
    notify: true,
  });
}

const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo";

/** The bots, the monitors they run, and how to start, pause or resume one. */
export function useSignalMonitors(): {
  bots: { id: string; name: string }[];
  monitors: SignalMonitor[];
  add(input: {
    botId: string;
    name: string;
    prompt: string;
    agentContext?: string;
    schedule: SignalSchedule;
  }): Promise<void>;
  setActive(routineId: string, active: boolean): Promise<void>;
} {
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const botsQuery = useQuery(queries.bots.list.queryOptions());
  const bots = (botsQuery.data ?? []).map(({ id, name }) => ({ id, name }));
  const botIds = bots.map((bot) => bot.id).slice(0, ROUTINE_MENTION_BATCH_MAX);
  const routinesQuery = useQuery({
    ...queries.routines.listForMentions.queryOptions({ input: { botIds } }),
    enabled: botIds.length > 0,
  });
  const names = new Map(bots.map((bot) => [bot.id, bot.name]));
  const monitors = (routinesQuery.data ?? []).flatMap(({ botId, routines }) =>
    routines
      .filter((routine) => routine.name.startsWith(SIGNAL_ROUTINE_PREFIX))
      .map((routine) => ({
        routineId: routine.id,
        name: routine.name.slice(SIGNAL_ROUTINE_PREFIX.length),
        botName: names.get(botId) ?? "",
        active: routine.active,
        nextRunAt: routine.nextRunAt,
        cron: routine.crons[0] ?? "",
      })),
  );
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: queries.routines.listForMentions.key() });
  return {
    bots,
    monitors,
    async add(input) {
      await createSignalRoutine(input);
      await refresh();
    },
    async setActive(routineId, active) {
      await rpc.routines.update({ routineId, active });
      await refresh();
    },
  };
}
