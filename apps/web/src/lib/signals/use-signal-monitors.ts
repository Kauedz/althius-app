import { ROUTINE_MENTION_BATCH_MAX } from "@althius/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../query";
import { rpc } from "../rpc";

/** A signal monitor is a scheduled routine of a bot whose name starts like this. */
export const SIGNAL_ROUTINE_PREFIX = "Signal · ";

export const SIGNAL_SCHEDULES = [
  { id: "business-days", cron: "0 9 * * 1-5" },
  { id: "weekly", cron: "0 9 * * 1" },
] as const;
export type SignalScheduleId = (typeof SIGNAL_SCHEDULES)[number]["id"];

export interface SignalMonitor {
  routineId: string;
  /** The signal's name, without the prefix. */
  name: string;
  botName: string;
  active: boolean;
  nextRunAt: string | null;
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
    schedule: SignalScheduleId;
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
      })),
  );
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: queries.routines.listForMentions.key() });
  return {
    bots,
    monitors,
    async add({ botId, name, prompt, agentContext, schedule }) {
      const cron = SIGNAL_SCHEDULES.find((item) => item.id === schedule)?.cron ?? "0 9 * * 1-5";
      await rpc.routines.create({
        botId,
        name: `${SIGNAL_ROUTINE_PREFIX}${name}`,
        prompt,
        ...(agentContext?.trim() ? { agentContext: agentContext.trim() } : {}),
        crons: [cron],
        timezone: timezone(),
        active: true,
        notify: true,
      });
      await refresh();
    },
    async setActive(routineId, active) {
      await rpc.routines.update({ routineId, active });
      await refresh();
    },
  };
}
