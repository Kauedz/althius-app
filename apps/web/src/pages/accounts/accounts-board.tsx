import type { Account, AccountStage, AssignableAccountStage } from "@althius/contracts";
import { ACCOUNT_STAGES, AssignableAccountStageSchema, CRM_STAGE } from "@althius/contracts";
import { cn, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { type DragEvent, useState } from "react";
import {
  AccountLink,
  CommitteeStack,
  CompanyMark,
  FitLabel,
  HeatBadge,
  useStageLabel,
} from "./account-parts";

const DRAG_TYPE = "application/x-althius-account";

function assignable(value: string): value is AssignableAccountStage {
  return AssignableAccountStageSchema.safeParse(value).success;
}

function AccountCard({
  account,
  onMove,
}: {
  account: Account;
  onMove: (accountId: string, stage: AssignableAccountStage) => void;
}) {
  const { t } = useLingui();
  const stageLabel = useStageLabel();
  return (
    <article
      aria-label={account.name}
      draggable
      onDragStart={(event: DragEvent) => {
        event.dataTransfer.setData(DRAG_TYPE, account.id);
        event.dataTransfer.effectAllowed = "move";
      }}
      className="flex cursor-grab flex-col gap-2 rounded-lg border border-border bg-card p-2.5 text-sm active:cursor-grabbing"
    >
      <span className="flex min-w-0 items-center gap-2">
        <CompanyMark name={account.name} domain={account.domain} />
        <AccountLink id={account.id} name={account.name} title={account.domain ?? undefined} />
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <HeatBadge fit={account.fit} hotSignals={account.hotSignals} />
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
      <NativeSelect
        size="sm"
        aria-label={t`Move to`}
        value={account.stage}
        onChange={(event) => {
          const next = event.target.value;
          if (assignable(next) && next !== account.stage) onMove(account.id, next);
        }}
        className="w-full"
      >
        {ACCOUNT_STAGES.map((stage) => (
          <NativeSelectOption
            key={stage}
            value={stage}
            disabled={stage === CRM_STAGE && account.stage !== CRM_STAGE}
          >
            {stageLabel(stage)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </article>
  );
}

/** One column per stage, in funnel order. Drag a card to another column, or pick the stage in its menu. */
export function AccountsBoard({
  accounts,
  onMove,
}: {
  accounts: Account[];
  onMove: (accountId: string, stage: AssignableAccountStage) => void;
}) {
  const stageLabel = useStageLabel();
  const [over, setOver] = useState<AccountStage | null>(null);

  function drop(event: DragEvent, stage: AccountStage) {
    event.preventDefault();
    setOver(null);
    if (!assignable(stage)) return;
    const account = accounts.find((item) => item.id === event.dataTransfer.getData(DRAG_TYPE));
    if (account && account.stage !== stage) onMove(account.id, stage);
  }

  return (
    <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2">
      {ACCOUNT_STAGES.map((stage) => {
        const cards = accounts.filter((account) => account.stage === stage);
        return (
          <section
            key={stage}
            aria-label={`${stageLabel(stage)}, ${cards.length}`}
            onDragOver={(event) => {
              if (!assignable(stage)) return;
              event.preventDefault();
              setOver(stage);
            }}
            onDragLeave={() => setOver((current) => (current === stage ? null : current))}
            onDrop={(event) => drop(event, stage)}
            className={cn(
              "flex w-64 shrink-0 flex-col gap-2 overflow-y-auto rounded-xl border border-border bg-muted/40 p-2",
              over === stage && "border-primary",
            )}
          >
            <h3 className="flex items-center justify-between px-1 py-1 text-sm font-medium text-muted-foreground">
              <span>{stageLabel(stage)}</span>
              <span className="tabular-nums">{cards.length}</span>
            </h3>
            {cards.map((account) => (
              <AccountCard key={account.id} account={account} onMove={onMove} />
            ))}
          </section>
        );
      })}
    </div>
  );
}
