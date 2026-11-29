import type { Account, AssignableAccountStage } from "@althius/contracts";
import { ASSIGNABLE_ACCOUNT_STAGES, CRM_STAGE } from "@althius/contracts";
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Check, ChevronDown } from "lucide-react";
import { memo, useState } from "react";
import { celebrate, warmCelebration } from "../../lib/celebrate";
import { OwnerChip, StageMark } from "./account-parts";

/** Interactive stage cell/control showing the hand-drawn stage marker and opening a stage menu when editable. */
export const StagePicker = memo(function StagePicker({
  account,
  onMove,
  onWin,
  className,
}: {
  account: Pick<Account, "id" | "name" | "stage" | "wonAt">;
  onMove?: ((stage: AssignableAccountStage) => void | Promise<void>) | undefined;
  onWin?: ((won: boolean) => void | Promise<void>) | undefined;
  className?: string;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);

  const triggerContent = (
    <span className="inline-flex items-center gap-1.5">
      <StageMark stage={account.stage} />
      {account.wonAt ? <StageMark stage="won" /> : null}
    </span>
  );

  if (!onMove) {
    return <span className={cn("inline-flex items-center", className)}>{triggerContent}</span>;
  }

  function run(action: () => void | Promise<void>) {
    void Promise.resolve(action()).catch(() => {});
  }

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next && onWin && !account.wonAt) warmCelebration();
      }}
    >
      <DropdownMenuTrigger
        aria-label={t`Change stage for ${account.name}`}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "group inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          className,
        )}
      >
        {triggerContent}
        <ChevronDown
          size={13}
          strokeWidth={1.8}
          aria-hidden="true"
          className="shrink-0 text-muted-foreground opacity-70 transition-opacity group-hover:opacity-100"
        />
      </DropdownMenuTrigger>
      {open ? (
        <DropdownMenuContent
          align="start"
          className="w-auto min-w-44"
          onClick={(event) => event.stopPropagation()}
        >
          {ASSIGNABLE_ACCOUNT_STAGES.map((stage) => (
            <DropdownMenuItem
              key={stage}
              onClick={() => {
                if (stage === account.stage) return;
                run(() => onMove(stage));
              }}
              className="justify-between gap-3 py-1.5"
            >
              <StageMark stage={stage} />
              {account.stage === stage ? (
                <Check size={14} strokeWidth={2} aria-hidden="true" className="text-foreground" />
              ) : null}
            </DropdownMenuItem>
          ))}
          {account.stage === CRM_STAGE ? (
            <DropdownMenuItem disabled className="justify-between gap-3 py-1.5">
              <StageMark stage={CRM_STAGE} />
              <Check size={14} strokeWidth={2} aria-hidden="true" className="text-foreground" />
            </DropdownMenuItem>
          ) : null}
          {onWin ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={(event) => {
                  const nextWon = !account.wonAt;
                  if (nextWon) {
                    const box = event.currentTarget.getBoundingClientRect();
                    celebrate(
                      box.width > 0
                        ? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
                        : { x: innerWidth / 2, y: innerHeight / 2 },
                    );
                  }
                  run(() => onWin(nextWon));
                }}
                className="justify-between gap-3 py-1.5"
              >
                <StageMark stage="won" />
                {account.wonAt ? (
                  <Check size={14} strokeWidth={2} aria-hidden="true" className="text-foreground" />
                ) : null}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      ) : null}
    </DropdownMenu>
  );
});

/** Displays the responsible owner of an account, with a transfer menu when allowed. */
export const OwnerPicker = memo(function OwnerPicker({
  account,
  members = [],
  canTransfer = false,
  onTransfer,
  className,
}: {
  account: Pick<Account, "id" | "name" | "assignedUserId" | "assignedUserName">;
  members?: ReadonlyArray<{ userId: string; name: string }>;
  canTransfer?: boolean;
  onTransfer?: ((userId: string) => void | Promise<void>) | undefined;
  className?: string;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const resolvedName =
    account.assignedUserName ??
    members.find((member) => member.userId === account.assignedUserId)?.name ??
    null;

  if (!canTransfer || !onTransfer || members.length <= 1) {
    return <OwnerChip name={resolvedName} className={className} />;
  }

  function transferTo(userId: string) {
    if (userId === account.assignedUserId) return;
    void Promise.resolve(onTransfer?.(userId)).catch(() => {});
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        aria-label={t`Transfer ${account.name} owner`}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "group inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          className,
        )}
      >
        <OwnerChip name={resolvedName} />
        <ChevronDown
          size={13}
          strokeWidth={1.8}
          aria-hidden="true"
          className="shrink-0 text-muted-foreground opacity-70 transition-opacity group-hover:opacity-100"
        />
      </DropdownMenuTrigger>
      {open ? (
        <DropdownMenuContent
          align="start"
          className="w-56"
          onClick={(event) => event.stopPropagation()}
        >
          {members.map((member) => (
            <DropdownMenuItem
              key={member.userId}
              onClick={() => transferTo(member.userId)}
              className="justify-between gap-2"
            >
              <OwnerChip name={member.name || member.userId} />
              {account.assignedUserId === member.userId ? (
                <Check size={14} strokeWidth={2} aria-hidden="true" className="shrink-0" />
              ) : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      ) : null}
    </DropdownMenu>
  );
});
