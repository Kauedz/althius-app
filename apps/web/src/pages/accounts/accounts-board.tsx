import type { Account, AccountStage, AssignableAccountStage } from "@althius/contracts";
import { ACCOUNT_STAGES, AssignableAccountStageSchema, CRM_STAGE } from "@althius/contracts";
import { cn, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import type { DragEvent } from "react";
import { useRef, useState } from "react";
import { celebrate, warmCelebration } from "../../lib/celebrate";
import {
  AccountLink,
  CommitteeStack,
  CompanyMark,
  FitLabel,
  SignalScoreGauge,
  StageMark,
  useStageLabel,
} from "./account-parts";
import { setCardDragImage } from "./drag-preview";

const DRAG_TYPE = "application/x-althius-account";

/** Won is a view over the accounts marked won, not a stage: the same account is in it and in its own stage column. */
const WON = "won" as const;
type Column = AccountStage | typeof WON;
const COLUMNS: Column[] = ACCOUNT_STAGES.flatMap((stage) =>
  stage === CRM_STAGE ? [stage, WON] : [stage],
);

function assignable(value: string): value is AssignableAccountStage {
  return AssignableAccountStageSchema.safeParse(value).success;
}

type Drag = { id: string; column: Column };

function AccountCard({
  account,
  column,
  placeholder,
  onMove,
  onWin,
  onDragStart,
  onDragEnd,
}: {
  account: Account;
  column: Column;
  /** While this card is the one being dragged, its place holds an empty slot. */
  placeholder: boolean;
  onMove: (accountId: string, stage: AssignableAccountStage) => void;
  onWin: (accountId: string, won: boolean) => void;
  onDragStart: (drag: Drag) => void;
  onDragEnd: () => void;
}) {
  const { t } = useLingui();
  const stageLabel = useStageLabel();
  const inWon = column === WON;
  const card = useRef<HTMLElement>(null);
  return (
    <article
      ref={card}
      aria-label={account.name}
      draggable
      onDragStart={(event: DragEvent<HTMLElement>) => {
        if (!account.wonAt) warmCelebration();
        event.dataTransfer.setData(DRAG_TYPE, account.id);
        event.dataTransfer.effectAllowed = "move";
        setCardDragImage(event, event.currentTarget);
        onDragStart({ id: account.id, column });
      }}
      onDragEnd={onDragEnd}
      className={cn(
        "flex cursor-grab flex-col gap-2 rounded-lg border border-border bg-card p-2.5 text-sm active:cursor-grabbing",
        placeholder && "border-dashed bg-transparent *:invisible",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <CompanyMark name={account.name} domain={account.domain} />
        <AccountLink id={account.id} name={account.name} title={account.domain ?? undefined} />
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <SignalScoreGauge score={account.signalScore ?? 0} />
        <FitLabel fit={account.fit} />
        <span className="ml-auto">
          <CommitteeStack names={account.committee} total={account.contactCount} />
        </span>
      </span>
      {account.lastSignal ? (
        <p className="truncate text-xs text-muted-foreground" title={account.lastSignal.phrase}>
          {account.lastSignal.phrase}
        </p>
      ) : null}
      {account.nextStepAt ? (
        <p
          data-testid={`account-next-step-${account.id}`}
          className={cn(
            "truncate text-xs",
            account.nextStepAt.slice(0, 10) < new Date().toISOString().slice(0, 10)
              ? "font-medium text-destructive"
              : account.nextStepAt.slice(0, 10) === new Date().toISOString().slice(0, 10)
                ? "font-medium text-warning"
                : "text-muted-foreground",
          )}
          title={account.nextStepNote ?? account.nextStepAt.slice(0, 10)}
        >
          {account.nextStepAt.slice(0, 10)}
          {account.nextStepNote ? ` · ${account.nextStepNote}` : ""}
        </p>
      ) : null}
      <NativeSelect
        size="sm"
        aria-label={t`Move to`}
        value={inWon ? WON : account.stage}
        onPointerDown={() => {
          if (!account.wonAt) warmCelebration();
        }}
        onFocus={() => {
          if (!account.wonAt) warmCelebration();
        }}
        onChange={(event) => {
          const next = event.target.value;
          if (next === WON) {
            const box = card.current?.getBoundingClientRect();
            onWin(account.id, true);
            celebrate(
              box
                ? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
                : { x: innerWidth / 2, y: innerHeight / 2 },
            );
          } else if (inWon) {
            onWin(account.id, false);
          } else if (assignable(next) && next !== account.stage) {
            onMove(account.id, next);
          }
        }}
        className="w-full"
      >
        {inWon ? (
          <>
            <NativeSelectOption value={WON}>{t`Won`}</NativeSelectOption>
            <NativeSelectOption value={account.stage}>
              {stageLabel(account.stage)}
            </NativeSelectOption>
          </>
        ) : (
          <>
            {ACCOUNT_STAGES.map((stage) => (
              <NativeSelectOption
                key={stage}
                value={stage}
                disabled={stage === CRM_STAGE && account.stage !== CRM_STAGE}
              >
                {stageLabel(stage)}
              </NativeSelectOption>
            ))}
            <NativeSelectOption value={WON} disabled={Boolean(account.wonAt)}>
              {t`Won`}
            </NativeSelectOption>
          </>
        )}
      </NativeSelect>
    </article>
  );
}

/**
 * One column per stage, in funnel order, and Won after In CRM. Drag a card to another column, or pick the column in its
 * menu. Won marks the same account, so it stays in its stage column too; taking a card out of Won only takes the win
 * back.
 */
export function AccountsBoard({
  accounts,
  onMove,
  onWin,
}: {
  accounts: Account[];
  onMove: (accountId: string, stage: AssignableAccountStage) => void;
  onWin: (accountId: string, won: boolean) => void;
}) {
  const { t } = useLingui();
  const stageLabel = useStageLabel();
  const [over, setOver] = useState<Column | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const source = useRef<Drag | null>(null);
  const columnLabel = (column: Column) => (column === WON ? t`Won` : stageLabel(column));

  const droppable = (column: Column) =>
    column === WON || assignable(column) || source.current?.column === WON;

  function finish() {
    source.current = null;
    setOver(null);
    setDragging(null);
  }

  function drop(event: DragEvent, column: Column) {
    event.preventDefault();
    const from = source.current;
    finish();
    const account = accounts.find((item) => item.id === event.dataTransfer.getData(DRAG_TYPE));
    if (!account) return;
    if (column === WON) {
      if (account.wonAt) return;
      onWin(account.id, true);
      celebrate({ x: event.clientX, y: event.clientY });
    } else if (from?.column === WON) {
      onWin(account.id, false);
    } else if (assignable(column) && account.stage !== column) {
      onMove(account.id, column);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2">
      {COLUMNS.map((column) => {
        const cards = accounts.filter((account) =>
          column === WON ? Boolean(account.wonAt) : account.stage === column,
        );
        return (
          <section
            key={column}
            aria-label={`${columnLabel(column)}, ${cards.length}`}
            onDragOver={(event) => {
              if (!droppable(column)) return;
              event.preventDefault();
              setOver(column);
            }}
            onDragLeave={() => setOver((current) => (current === column ? null : current))}
            onDrop={(event) => drop(event, column)}
            className={cn(
              "flex w-64 shrink-0 flex-col gap-2 overflow-y-auto rounded-xl border border-border bg-muted/40 p-2 transition-colors",
              over === column && "bg-accent",
            )}
          >
            <h2 className="flex items-center justify-between px-1 py-1 text-sm font-medium text-muted-foreground">
              <StageMark stage={column} label={columnLabel(column)} />
              <span className="tabular-nums">{cards.length}</span>
            </h2>
            {cards.map((account) => (
              <AccountCard
                key={account.id}
                account={account}
                column={column}
                placeholder={dragging === `${column}:${account.id}`}
                onMove={onMove}
                onWin={onWin}
                onDragStart={(drag) => {
                  source.current = drag;
                  // After the browser has taken the picture of the drag, so the slot never shows up in it.
                  setTimeout(() => {
                    if (source.current === drag) setDragging(`${drag.column}:${drag.id}`);
                  }, 0);
                }}
                onDragEnd={finish}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}
