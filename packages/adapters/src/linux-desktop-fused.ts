import type { ComputerAction } from "@althius/adapter-kit";
import { clampRounded, shellQuote } from "./computer-support.js";
import { parseExtraDisplayObservation } from "./extra-displays.js";

/** Boat's synchronous command wall is 25s; fall back to un-fused calls when sleeps exceed 20s. */
export const FUSED_MAX_ESTIMATED_SLEEP_MS = 20_000;

export function isComputerFusedActionsEnabled(
  source: { COMPUTER_FUSED_ACTIONS_ENABLED?: string } = process.env,
): boolean {
  return source.COMPUTER_FUSED_ACTIONS_ENABLED === "true";
}

export function estimatedBatchSleepMs(
  actions: readonly ComputerAction[],
  settleMs?: number,
): number {
  let total = settleMs ? clampRounded(settleMs, 0, 5_000) : 0;
  for (const action of actions) {
    if (action.kind === "wait") total += clampRounded(action.ms, 0, 5_000);
  }
  return total;
}

export function buildFusedDesktopActCommand(input: {
  browserProfilePath: string;
  browserLauncherPath: string;
  actionCommands: readonly string[];
  settleMs?: number;
  observeCommand?: string;
}): string {
  const lines = [
    "mkdir -p /tmp/althius",
    "__althius_dir=$(mktemp -d /tmp/althius/fused-XXXXXX)",
    `trap 'rm -rf "$__althius_dir"' EXIT`,
    `export CHROME_USER_DATA_DIR=${shellQuote(input.browserProfilePath)} BROWSER=${input.browserLauncherPath}`,
    "__althius_completed=0",
  ];
  for (const actionCommand of input.actionCommands) {
    lines.push(
      "if (",
      actionCommand,
      ') >/dev/null 2>"$__althius_dir/err"; then',
      "  __althius_completed=$((__althius_completed + 1))",
      "else",
      "  __althius_rc=$?",
      `  printf 'ALTHIUS_COMPLETED=%d\\n' "$__althius_completed"`,
      '  cat "$__althius_dir/err" >&2 || true',
      '  exit "$__althius_rc"',
      "fi",
    );
  }
  if (input.settleMs && input.settleMs > 0) {
    lines.push(`sleep ${clampRounded(input.settleMs, 0, 5_000) / 1000}`);
  }
  lines.push(`printf 'ALTHIUS_COMPLETED=%d\\n' "$__althius_completed"`);
  if (input.observeCommand) {
    lines.push(
      "printf 'ALTHIUS_OBS_START\\n'",
      "(",
      input.observeCommand,
      ")",
      "printf '\\nALTHIUS_OBS_END\\n'",
    );
  }
  return lines.join("\n");
}

export function parseFusedDesktopActOutput(stdout: string): {
  completed?: number;
  observation?: ReturnType<typeof parseExtraDisplayObservation>;
} {
  const completedMatch = stdout.match(/(?:^|\r?\n)ALTHIUS_COMPLETED=(\d+)\b/);
  const completed = completedMatch ? Number(completedMatch[1]) : undefined;
  const obsMatch = stdout.match(/ALTHIUS_OBS_START\r?\n([\s\S]*?)\r?\nALTHIUS_OBS_END/);
  const observation = obsMatch?.[1] ? parseExtraDisplayObservation(obsMatch[1]) : undefined;
  return {
    ...(completed !== undefined ? { completed } : {}),
    ...(observation ? { observation } : {}),
  };
}
