import type { CustomSignalDefinition } from "@althius/contracts";
import type { SignalType } from "@althius/core/signal-catalog";
import { SIGNAL_FAMILIES } from "@althius/core/signal-catalog";
import { toast } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { rpc } from "../../lib/rpc";
import { useLocalizedSignals } from "../../lib/signals/localized-signals";
import { useMonitorPrompt } from "../../lib/signals/use-monitor-prompt";
import { useSignalMonitors } from "../../lib/signals/use-signal-monitors";
import { useSignalOverview } from "../../lib/signals/use-signal-overview";
import { useSignalConnections } from "../../lib/signals/use-signal-setup";
import { hiddenSignalTypes, visibleSignalTypes } from "../../lib/signals/visible-signals";
import { clearActivationChecklistCache } from "../shell/activation-checklist";
import type { CreateCustomSignalFormValues } from "./custom-signal-dialog";
import { CustomSignalDialog } from "./custom-signal-dialog";
import { MySignals } from "./my-signals";
import { SignalCard } from "./signal-card";
import { SignalDialog } from "./signal-dialog";
import { SignalFamilySection } from "./signal-family-section";
import { buildSignalAutomationGraph } from "./signal-workflow-builder";
import { WhenNear } from "./when-near";

/**
 * Signals page organized into two clear sections:
 * 1. Active Signals (active monitors + user-defined custom signals with `+ Create custom signal`)
 * 2. Ready Signal Catalog (1-click monitor activation or `Open as Automation` directly in `/app/automacoes`)
 */
export function SignalsPage() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const { localizeFamily, localizeType } = useLocalizedSignals();
  const { bots, monitors, add, setActive } = useSignalMonitors();
  const { hotAccounts, activeSequences, accounts } = useSignalOverview();
  const monitorPrompt = useMonitorPrompt();
  const connections = useSignalConnections();
  const [opened, setOpened] = useState<SignalType | null>(null);
  const [creatingCustom, setCreatingCustom] = useState(false);
  const [customSignals, setCustomSignals] = useState<CustomSignalDefinition[]>([]);

  const loadCustomSignals = useCallback(async () => {
    const listFn = rpc.customSignals?.list;
    if (typeof listFn !== "function") return;
    try {
      const items = await listFn();
      setCustomSignals(items);
    } catch {
      // Ignore in isolated test harnesses without customSignals mocked.
    }
  }, []);

  useEffect(() => {
    void loadCustomSignals();
  }, [loadCustomSignals]);

  const createWorkflowForSignal = useCallback(
    async (options: {
      signalName: string;
      signalKind: string;
      customSignalId?: string | null;
      existingWorkflowId?: string | null;
    }) => {
      if (options.existingWorkflowId) {
        navigate(`/app/automacoes?workflow=${encodeURIComponent(options.existingWorkflowId)}`);
        return;
      }
      const createWf = rpc.automations?.create;
      if (typeof createWf !== "function") {
        navigate("/app/automacoes");
        return;
      }
      const defaultBotId = bots[0]?.id ?? null;
      const created = await createWf({
        name: options.signalName,
        description: t`Triggered by signal: ${options.signalName}`,
        defaultBotId,
        active: false,
        graph: buildSignalAutomationGraph({
          signalName: options.signalName,
          signalKind: options.signalKind,
          customSignalId: options.customSignalId,
          botId: defaultBotId,
        }),
      });
      if (options.customSignalId && typeof rpc.customSignals?.update === "function") {
        await rpc.customSignals
          .update({ id: options.customSignalId, workflowId: created.id })
          .catch(() => undefined);
      }
      clearActivationChecklistCache();
      navigate(`/app/automacoes?workflow=${encodeURIComponent(created.id)}`);
    },
    [bots, navigate, t],
  );

  async function handleCreateCustomSignal(values: CreateCustomSignalFormValues) {
    const created = await rpc.customSignals.create({
      name: values.name,
      description: values.description,
      sources: values.sources,
      keywords: values.keywords,
      rubricPrompt: values.rubricPrompt,
      watchUrl: values.watchUrl,
      scheduleCron: values.scheduleCron,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo",
      active: true,
    });
    setCustomSignals((prev) => [created, ...prev]);
    clearActivationChecklistCache();
    toast.success(t`Custom signal created`);
    return created;
  }

  async function handleToggleCustomSignal(id: string, active: boolean) {
    const updated = await rpc.customSignals.update({ id, active });
    setCustomSignals((prev) => prev.map((item) => (item.id === id ? updated : item)));
  }

  async function handleDeleteCustomSignal(id: string) {
    await rpc.customSignals.delete({ id });
    setCustomSignals((prev) => prev.filter((item) => item.id !== id));
    toast.success(t`Custom signal removed`);
  }

  const monitoredNames = new Set(monitors.map((monitor) => monitor.name));
  const matchesType = (monitorName: string, type: SignalType) => {
    const locName = localizeType(type).name;
    return (
      monitorName === type.name ||
      monitorName === locName ||
      monitorName.startsWith(`${type.name} · `) ||
      monitorName.startsWith(`${locName} · `)
    );
  };
  const activeOf = (type: SignalType) =>
    monitors.filter((monitor) => matchesType(monitor.name, type) && monitor.active).length;
  const monitorOf = (type: SignalType) =>
    monitors.find((monitor) => matchesType(monitor.name, type));
  const openedMonitor = opened ? monitorOf(opened) : undefined;
  const followed = visibleSignalTypes();
  const hidden = hiddenSignalTypes();
  const shownMonitors = monitors.filter(
    (monitor) => !hidden.some((type) => matchesType(monitor.name, type)),
  );

  const cards = (types: SignalType[]) =>
    types.map((type) => (
      <SignalCard key={type.id} type={type} active={activeOf(type)} onOpen={setOpened} />
    ));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-10 overflow-auto px-6 pb-10">
      <MySignals
        monitors={shownMonitors}
        customSignals={customSignals}
        hotAccounts={hotAccounts}
        activeSequences={activeSequences}
        onToggle={setActive}
        onRunNow={async (routineId) => {
          await rpc.routines.testRun({ routineId });
        }}
        onCreateCustomSignal={() => setCreatingCustom(true)}
        onToggleCustomSignal={handleToggleCustomSignal}
        onDeleteCustomSignal={handleDeleteCustomSignal}
        onOpenCustomSignalAutomation={(signal) =>
          createWorkflowForSignal({
            signalName: signal.name,
            signalKind: "custom",
            customSignalId: signal.id,
            existingWorkflowId: signal.workflowId,
          })
        }
        automationsHref="/app/automacoes"
      />

      <div className="flex flex-col gap-8">
        <h2 className="text-lg font-light text-foreground">
          <Trans>Ready signal catalog</Trans>
        </h2>
        {SIGNAL_FAMILIES.map((family) => {
          const inFamily = followed.filter((type) => type.familyId === family.id);
          return inFamily.length > 0 ? (
            <WhenNear key={family.id}>
              <SignalFamilySection
                id={`family-${family.id}`}
                familyId={family.id}
                title={localizeFamily(family).name}
                count={inFamily.length}
              >
                {cards(inFamily)}
              </SignalFamilySection>
            </WhenNear>
          ) : null;
        })}
      </div>

      <CustomSignalDialog
        open={creatingCustom}
        onOpenChange={setCreatingCustom}
        onCreate={handleCreateCustomSignal}
        onCreateAndOpenAutomation={async (values) => {
          const created = await handleCreateCustomSignal(values);
          await createWorkflowForSignal({
            signalName: created.name,
            signalKind: "custom",
            customSignalId: created.id,
          });
        }}
      />

      <SignalDialog
        type={opened}
        bots={bots}
        accounts={accounts}
        monitored={
          opened
            ? monitoredNames.has(opened.name) || monitoredNames.has(localizeType(opened).name)
            : false
        }
        hasSpecificMonitors={opened ? monitors.some((m) => matchesType(m.name, opened)) : false}
        connected={connections.connected}
        canManage={connections.canManage}
        apifyAvailable={connections.apifyAvailable}
        onAdd={async (botId, selected, schedule, kindIds, selectedAccounts, options) => {
          const { text: prompt, agentContext } = monitorPrompt(
            selected,
            kindIds,
            selectedAccounts,
            options,
          );
          const [only] = selectedAccounts;
          const name =
            selectedAccounts.length === 1 && only
              ? `${selected.name} · ${only.name}`
              : selectedAccounts.length > 1
                ? t`${selected.name} · ${selectedAccounts.length} accounts`
                : selected.name;
          await add({ botId, name, prompt, agentContext, schedule });
          clearActivationChecklistCache();
        }}
        onConnectApify={connections.connectApify}
        onDraftNow={
          openedMonitor
            ? async () => {
                await rpc.routines.testRun({ routineId: openedMonitor.routineId });
              }
            : undefined
        }
        onOpenAsAutomation={(selected) =>
          createWorkflowForSignal({
            signalName: localizeType(selected).name,
            signalKind: selected.id,
          })
        }
        onClose={() => setOpened(null)}
      />
    </div>
  );
}
