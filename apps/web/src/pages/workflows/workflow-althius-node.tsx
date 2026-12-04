// Nós do Althius no canvas (W2c): sinal, conta/contato, passo de cadência e pergunta da cadência.
// Sem equivalente no OpenBot; usa os componentes e tokens do Althius (NativeSelect, Input) e lê os dados que o
// Althius já tem (contas, contatos) pelo oRPC.
import type { AlthiusWorkflowNode } from "@althius/contracts";
import {
  ALTHIUS_WORKFLOW_NODES,
  CADENCE_CHECKS,
  cadenceCheckConfig,
  cadenceStepConfig,
  SEQUENCE_CHANNELS,
} from "@althius/contracts";
import { Input, NativeSelect, NativeSelectOption } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Building2, GitBranch, ListOrdered, Radar } from "lucide-react";
import { rpc } from "../../lib/rpc";
import { visibleSignalTypes } from "../../lib/signals/visible-signals";

export function useAlthiusNodeLabels(): Record<AlthiusWorkflowNode, string> {
  const { t } = useLingui();
  return {
    signal: t`Signal`,
    account: t`Account or contact`,
    cadence_step: t`Cadence step`,
    cadence_check: t`Cadence question`,
  };
}

export function AlthiusNodeIcon({
  kind,
  className,
}: {
  kind: AlthiusWorkflowNode;
  className?: string;
}) {
  const props = { className: className ?? "size-4", "aria-hidden": true } as const;
  switch (kind) {
    case "signal":
      return <Radar {...props} />;
    case "account":
      return <Building2 {...props} />;
    case "cadence_step":
      return <ListOrdered {...props} />;
    case "cadence_check":
      return <GitBranch {...props} />;
  }
}

export const ALTHIUS_ADD_ITEMS: readonly AlthiusWorkflowNode[] = ALTHIUS_WORKFLOW_NODES;

type Config = Record<string, unknown>;

function useAccounts() {
  return useQuery({
    queryKey: ["workflows", "accounts"],
    queryFn: () => rpc.accounts.list({}),
    staleTime: 60_000,
  });
}

function useContacts(accountId: string | undefined) {
  return useQuery({
    queryKey: ["workflows", "contacts", accountId ?? ""],
    queryFn: () => rpc.contacts.list({ accountId }),
    enabled: Boolean(accountId),
    staleTime: 60_000,
  });
}

const str = (config: Config, key: string) =>
  typeof config[key] === "string" ? (config[key] as string) : "";

export function AlthiusNodeBody({
  kind,
  config,
  onConfig,
}: {
  kind: AlthiusWorkflowNode;
  config: Config;
  onConfig: (patch: Config) => void;
}) {
  const { t } = useLingui();
  const accountId = str(config, "accountId") || undefined;
  const accounts = useAccounts();
  const contacts = useContacts(kind === "account" ? accountId : undefined);

  const channelLabels = { email: t`Email`, linkedin: "LinkedIn", whatsapp: "WhatsApp" } as const;
  const linkedinLabels = {
    connection: t`Connection invite`,
    connection_note: t`Connection invite with a note`,
    message: t`Message`,
  } as const;
  const checkLabels = {
    connection_accepted: t`Invite accepted?`,
    replied: t`Replied to the email?`,
    opened: t`Opened the email?`,
  } as const;

  if (kind === "signal") {
    const scope = str(config, "scope") || "all";
    return (
      <div className="grid gap-2">
        <NativeSelect
          aria-label={t`Which signals`}
          data-wfc-no-drag
          value={scope}
          onChange={(event) =>
            onConfig({
              scope: event.target.value,
              ...(event.target.value === "type" ? {} : { signalTypeId: undefined }),
            })
          }
        >
          <NativeSelectOption value="all">{t`Any signal on the companies I follow`}</NativeSelectOption>
          <NativeSelectOption value="type">{t`Only one kind of signal`}</NativeSelectOption>
        </NativeSelect>
        {scope === "type" ? (
          <NativeSelect
            aria-label={t`Kind of signal`}
            data-wfc-no-drag
            value={str(config, "signalTypeId")}
            onChange={(event) => onConfig({ signalTypeId: event.target.value || undefined })}
          >
            <NativeSelectOption value="">{t`Choose a signal`}</NativeSelectOption>
            {visibleSignalTypes().map((type) => (
              <NativeSelectOption key={type.id} value={type.id}>
                {type.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
      </div>
    );
  }

  if (kind === "account") {
    return (
      <div className="grid gap-2">
        <NativeSelect
          aria-label={t`Account`}
          data-wfc-no-drag
          value={accountId ?? ""}
          onChange={(event) =>
            onConfig({ accountId: event.target.value || undefined, contactId: undefined })
          }
        >
          <NativeSelectOption value="">{t`The company that started the workflow`}</NativeSelectOption>
          {(accounts.data ?? []).map((account) => (
            <NativeSelectOption key={account.id} value={account.id}>
              {account.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {accountId ? (
          <NativeSelect
            aria-label={t`Contact`}
            data-wfc-no-drag
            value={str(config, "contactId")}
            onChange={(event) => onConfig({ contactId: event.target.value || undefined })}
          >
            <NativeSelectOption value="">{t`Any contact`}</NativeSelectOption>
            {(contacts.data ?? []).map((contact) => (
              <NativeSelectOption key={contact.id} value={contact.id}>
                {contact.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
      </div>
    );
  }

  if (kind === "cadence_step") {
    const step = cadenceStepConfig({ config });
    return (
      <div className="grid gap-2">
        <div className="grid grid-cols-2 gap-2">
          <NativeSelect
            aria-label={t`Channel`}
            data-wfc-no-drag
            value={step.channel}
            onChange={(event) => onConfig({ channel: event.target.value })}
          >
            {SEQUENCE_CHANNELS.map((channel) => (
              <NativeSelectOption key={channel} value={channel}>
                {channelLabels[channel]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <span className="flex items-center gap-1 text-[12px] text-muted-foreground">
            <Input
              type="number"
              min={0}
              max={60}
              aria-label={t`Business days after the step before`}
              data-wfc-no-drag
              className="h-8 w-16"
              value={step.delayDays}
              onChange={(event) => onConfig({ delayDays: Number(event.target.value) || 0 })}
            />
            {t`days`}
          </span>
        </div>
        {step.channel === "linkedin" ? (
          <NativeSelect
            aria-label={t`What LinkedIn sends`}
            data-wfc-no-drag
            value={step.linkedinKind ?? "message"}
            onChange={(event) => onConfig({ linkedinKind: event.target.value })}
          >
            {(["connection", "connection_note", "message"] as const).map((value) => (
              <NativeSelectOption key={value} value={value}>
                {linkedinLabels[value]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : null}
      </div>
    );
  }

  const check = cadenceCheckConfig({ config });
  return (
    <div className="grid gap-1">
      <NativeSelect
        aria-label={t`Question`}
        data-wfc-no-drag
        value={check.condition}
        onChange={(event) => onConfig({ condition: event.target.value })}
      >
        {CADENCE_CHECKS.map((condition) => (
          <NativeSelectOption key={condition} value={condition}>
            {checkLabels[condition]}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <div className="grid gap-1">
        {(["yes", "no"] as const).map((branch) => (
          <div
            key={branch}
            className="flex items-center justify-between rounded-md bg-foreground/[0.04] px-2 py-1 text-[12px] text-muted-foreground"
          >
            <span>{branch === "yes" ? t`Yes` : t`No`}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Uma linha com a configuração do nó do Althius, mostrada no cartão compacto enquanto ele não está selecionado
 * (a configuração completa, com os campos, aparece ao selecionar o nó).
 */
export function AlthiusNodeSummary({
  kind,
  config,
}: {
  kind: AlthiusWorkflowNode;
  config: Config;
}) {
  const { t } = useLingui();
  const channelLabels = { email: t`Email`, linkedin: "LinkedIn", whatsapp: "WhatsApp" } as const;
  const linkedinLabels = {
    connection: t`Connection invite`,
    connection_note: t`Connection invite with a note`,
    message: t`Message`,
  } as const;
  const checkLabels = {
    connection_accepted: t`Invite accepted?`,
    replied: t`Replied to the email?`,
    opened: t`Opened the email?`,
  } as const;
  const parts: string[] = [];
  if (kind === "cadence_step") {
    const step = cadenceStepConfig({ config });
    parts.push(
      step.channel === "linkedin" && step.linkedinKind
        ? `${channelLabels.linkedin} · ${linkedinLabels[step.linkedinKind]}`
        : channelLabels[step.channel],
    );
    if (step.delayDays > 0) {
      const days = step.delayDays;
      parts.push(t`${days} business days`);
    }
  } else if (kind === "cadence_check") {
    parts.push(checkLabels[cadenceCheckConfig({ config }).condition]);
  } else if (kind === "signal") {
    const typeId = str(config, "signalTypeId");
    const typeName = typeId
      ? visibleSignalTypes().find((type) => type.id === typeId)?.name
      : undefined;
    parts.push(
      str(config, "scope") === "type"
        ? (typeName ?? t`Only one kind of signal`)
        : t`Any signal on the companies I follow`,
    );
  }
  if (parts.length === 0) return null;
  return (
    <div className="wfc-althius-summary" data-testid="wfc-althius-summary">
      {parts.join(" · ")}
    </div>
  );
}
