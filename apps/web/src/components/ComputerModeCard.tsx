import type { ComputerStatus } from "@althius/contracts";
import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { type ComputerMode, computerModeFor } from "../lib/computer-sandbox";

type ComputerModeCardProps = {
  sandboxProvider?: string | null;
  /** Minutes of inactivity before a cloud computer sleeps; null when it never sleeps. */
  idleMinutes?: number | null;
  /** Live state of the cloud computer when known. */
  computerState?: ComputerStatus["state"] | null;
  /** Optional maintenance actions (Stop, Recover, Reset, Update) rendered in the card header. */
  actions?: ReactNode;
};

/**
 * Tells the user which kind of computer their bots use and what that means for files, sign-ins
 * and isolation. Product language only: the runtime behind it is never named.
 */
export function ComputerModeCard({
  sandboxProvider,
  idleMinutes,
  computerState,
  actions,
}: ComputerModeCardProps) {
  const mode = computerModeFor(sandboxProvider);
  return (
    <section
      data-testid="computer-mode-card"
      data-computer-mode={mode}
      aria-labelledby="computer-mode-title"
      className="rounded-xl border border-border px-4 py-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="computer-mode-title" className="text-heading3 font-medium text-foreground">
          <ModeTitle mode={mode} />
        </h3>
        <div className="flex items-center gap-1.5">
          <ModeStatus mode={mode} state={computerState} />
          {mode === "cloud" ? actions : null}
        </div>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
        <ModeSummary mode={mode} />
      </p>
      {mode === "cloud" ? (
        <ul className="mt-3 grid gap-2 text-[13px] leading-relaxed text-foreground">
          <Fact>
            <Trans>
              Private to you: other people in this space and other spaces cannot see your files,
              screen or sign-ins.
            </Trans>
          </Fact>
          <Fact>
            <Trans>
              Your bots share it, each on its own screen. Sites you sign in to stay signed in, even
              after a restart.
            </Trans>
          </Fact>
          <Fact>
            {idleMinutes ? (
              <Trans>
                Sleeps after {idleMinutes} minutes without activity and wakes up when a bot needs
                it. Your files stay where they are.
              </Trans>
            ) : (
              <Trans>Stays on while bots work. Your files persist between sessions.</Trans>
            )}
          </Fact>
          <Fact>
            <Trans>
              If something breaks, open the computer and use More computer actions to stop, reset or
              recover it.
            </Trans>
          </Fact>
        </ul>
      ) : null}
      {mode === "this-device" ? (
        <ul className="mt-3 grid gap-2 text-[13px] leading-relaxed text-foreground">
          <Fact>
            <Trans>Bots run commands and save files in your home folder on this computer.</Trans>
          </Fact>
          <Fact>
            <Trans>There is no separate desktop or browser screen to watch.</Trans>
          </Fact>
          <Fact>
            <Trans>
              Meant for local development. Accounts on the online version get a private cloud
              computer instead.
            </Trans>
          </Fact>
        </ul>
      ) : null}
    </section>
  );
}

function ModeTitle({ mode }: { mode: ComputerMode }) {
  if (mode === "cloud") return <Trans>Cloud computer</Trans>;
  if (mode === "this-device") return <Trans>This computer</Trans>;
  return <Trans>No computer</Trans>;
}

function ModeSummary({ mode }: { mode: ComputerMode }) {
  if (mode === "cloud") {
    return (
      <Trans>
        Your bots use a private Linux computer in the cloud with a desktop, a browser, a terminal
        and files.
      </Trans>
    );
  }
  if (mode === "this-device") {
    return (
      <Trans>Your bots use the computer this app is running on, without a Linux desktop.</Trans>
    );
  }
  return (
    <Trans>
      Bots can still chat, research and use your connected apps, but they cannot open a browser or
      work with files.
    </Trans>
  );
}

function ModeStatus({
  mode,
  state,
}: {
  mode: ComputerMode;
  state?: ComputerStatus["state"] | null;
}) {
  const isError = mode === "cloud" && state === "error";
  const isAsleep = mode === "cloud" && (state === "suspended" || state === "stopped");
  const isBooting = mode === "cloud" && state === "booting";
  // Only the production mode reads as a positive state; local development is neutral, not "on".
  const active = mode === "cloud" && !isError && !isAsleep && !isBooting;
  const toneClass = isError
    ? "text-destructive"
    : active
      ? "text-success"
      : "text-muted-foreground";
  return (
    <span
      data-testid="computer-mode-status"
      className={`inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-[12px] font-medium ${toneClass}`}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {mode === "cloud" ? (
        isError ? (
          <Trans>Needs recovery</Trans>
        ) : isBooting ? (
          <Trans>Booting</Trans>
        ) : isAsleep ? (
          <Trans>Asleep</Trans>
        ) : (
          <Trans>Active</Trans>
        )
      ) : null}
      {mode === "this-device" ? <Trans>Local development</Trans> : null}
      {mode === "off" ? <Trans>Off</Trans> : null}
    </span>
  );
}

function Fact({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2">
      <span aria-hidden className="mt-[7px] size-1 shrink-0 rounded-full bg-muted-foreground" />
      <span>{children}</span>
    </li>
  );
}
