import type {
  Contact,
  CreateSequenceInput,
  LinkedinKind,
  SequenceChannel,
  ValidateWhatsappResult,
} from "@althius/contracts";
import { LINKEDIN_KINDS, SEQUENCE_CHANNELS, SEQUENCE_NAME_MAX_LENGTH } from "@althius/contracts";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { CheckCircle2, Loader2, Plus, ShieldAlert, Sparkles, Trash2 } from "lucide-react";
import type { FormEvent } from "react";
import { useMemo, useState } from "react";
import { openModuleCopilot } from "../../lib/copilot-context";
import { clearActivationChecklistCache } from "../shell/activation-checklist";
import { useChannelLabels, useLinkedinKindLabels } from "./sequence-labels";
import type { SequenceTemplate, SequenceTemplateStep } from "./sequence-templates";
import { sequenceTemplates } from "./sequence-templates";

function emptyStep(): SequenceTemplateStep {
  return {
    channel: "email",
    linkedinKind: "message",
    title: "",
    subject: "",
    body: "",
    delayDays: 0,
  };
}

/**
 * Self-service sequence creator:
 * - Pick 1 (or multiple) reachable accounts and optional contact
 * - Load a ready multi-step template or ask Copilot inline without leaving Sequences
 * - Edit steps, channels, and wait intervals before creating
 */
export function NewSequenceDialog({
  open,
  onOpenChange,
  accounts,
  contacts = [],
  onAccountChange,
  onValidateWhatsapp,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: { id: string; name: string; reachable?: boolean }[];
  contacts?: readonly Pick<
    Contact,
    "id" | "name" | "phone" | "email" | "linkedinUrl" | "whatsappStatus"
  >[];
  onAccountChange?: (accountId: string) => void;
  onValidateWhatsapp?: (phone: string, contactId: string) => Promise<ValidateWhatsappResult>;
  onCreate: (input: CreateSequenceInput) => Promise<void>;
}) {
  const { t } = useLingui();
  const channels = useChannelLabels();
  const kinds = useLinkedinKindLabels();
  const templates = useMemo(() => sequenceTemplates(), []);

  const [accountId, setAccountId] = useState("");
  const [extraAccountIds, setExtraAccountIds] = useState<string[]>([]);
  const [showMultiAccount, setShowMultiAccount] = useState(false);
  const [contactId, setContactId] = useState("");
  const [name, setName] = useState("");
  const [steps, setSteps] = useState<SequenceTemplateStep[]>([emptyStep()]);
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [checkingWhatsapp, setCheckingWhatsapp] = useState(false);
  const [whatsappResult, setWhatsappResult] = useState<ValidateWhatsappResult | null>(null);

  const chosen =
    accountId || (accounts.find((a) => a.reachable !== false) ?? accounts[0])?.id || "";
  const selectedContact = contacts.find((c) => c.id === contactId);
  const safeStepIndex = Math.min(activeStepIndex, Math.max(0, steps.length - 1));
  const currentStep = steps[safeStepIndex] ?? emptyStep();

  const reachableOthers = useMemo(
    () => accounts.filter((acc) => acc.id !== chosen && acc.reachable !== false),
    [accounts, chosen],
  );

  function updateStep(index: number, patch: Partial<SequenceTemplateStep>) {
    setSteps((prev) => prev.map((step, i) => (i === index ? { ...step, ...patch } : step)));
  }

  function applyTemplate(template: SequenceTemplate) {
    if (!name.trim()) setName(template.defaultName);
    setSteps(template.steps.map((step) => ({ ...step })));
    setActiveStepIndex(0);
    setWhatsappResult(null);
  }

  function addStep() {
    setSteps((prev) => [
      ...prev,
      {
        channel: currentStep.channel,
        linkedinKind: "message",
        title: "",
        subject: "",
        body: "",
        delayDays: 2,
      },
    ]);
    setActiveStepIndex(steps.length);
  }

  function removeStep(index: number) {
    if (steps.length <= 1) return;
    setSteps((prev) => prev.filter((_, i) => i !== index));
    setActiveStepIndex((prev) => Math.max(0, Math.min(prev, steps.length - 2)));
  }

  const allStepsValid = steps.every((step) => {
    const needsBody = step.channel !== "linkedin" || step.linkedinKind !== "connection";
    const whatsappOk =
      step.channel !== "whatsapp" ||
      !selectedContact ||
      selectedContact.whatsappStatus === "valid" ||
      whatsappResult?.status === "valid";
    return (
      step.title.trim().length > 0 &&
      (!needsBody || step.body.trim().length > 0) &&
      (step.channel !== "email" || step.subject.trim().length > 0) &&
      whatsappOk
    );
  });

  const ready = Boolean(chosen && name.trim() && steps.length > 0 && allStepsValid);
  const needsBody = currentStep.channel !== "linkedin" || currentStep.linkedinKind !== "connection";

  async function validateWhatsappPhone() {
    if (!onValidateWhatsapp || !selectedContact?.phone || checkingWhatsapp) return;
    setCheckingWhatsapp(true);
    setWhatsappResult(null);
    try {
      setWhatsappResult(await onValidateWhatsapp(selectedContact.phone, selectedContact.id));
    } catch {
      setWhatsappResult({ status: "no_account", identifier: null });
    } finally {
      setCheckingWhatsapp(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setFailed(false);
    const targetAccounts = [
      chosen,
      ...extraAccountIds.filter((id) => id !== chosen && accounts.some((a) => a.id === id)),
    ];
    try {
      for (const targetId of targetAccounts) {
        const useContact = targetId === chosen && contactId ? contactId : undefined;
        await onCreate({
          accountId: targetId,
          name: name.trim(),
          steps: steps.map((step, index) => {
            const stepNeedsBody = step.channel !== "linkedin" || step.linkedinKind !== "connection";
            return {
              channel: step.channel,
              ...(step.channel === "linkedin" && step.linkedinKind !== "message"
                ? { linkedinKind: step.linkedinKind }
                : {}),
              ...(useContact ? { contactId: useContact } : {}),
              ...(index > 0 && step.delayDays > 0 ? { delayDays: step.delayDays } : {}),
              title: step.title.trim(),
              ...(step.channel === "email" ? { subject: step.subject.trim() } : {}),
              body: stepNeedsBody ? step.body.trim() : "",
            };
          }),
        });
      }
      clearActivationChecklistCache();
      setName("");
      setContactId("");
      setExtraAccountIds([]);
      setShowMultiAccount(false);
      setSteps([emptyStep()]);
      setActiveStepIndex(0);
      setWhatsappResult(null);
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  const chosenAccountName = accounts.find((a) => a.id === chosen)?.name ?? "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            <Trans>New sequence</Trans>
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-3">
          {/* Quick templates + Copilot writer */}
          <div
            data-testid="sequence-template-picker"
            className="flex flex-wrap items-center gap-1.5"
          >
            {templates.map((template) => (
              <button
                key={template.id}
                type="button"
                data-testid={`sequence-template-${template.id}`}
                onClick={() => applyTemplate(template)}
                className="rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-muted"
              >
                {template.label}
              </button>
            ))}
            <button
              type="button"
              data-testid="sequence-draft-copilot"
              onClick={() => {
                onOpenChange(false);
                openModuleCopilot({
                  prompt: chosenAccountName
                    ? t`Write a 3-step B2B outreach sequence for ${chosenAccountName} aligned with my ICP (subject, message, and wait days for each step).`
                    : t`Write a 3-step B2B outreach sequence aligned with my ICP (subject, message, and wait days for each step).`,
                  autoSend: true,
                });
              }}
              className="ml-auto inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <Sparkles className="size-3" aria-hidden="true" />
              <Trans>Draft with Copilot</Trans>
            </button>
          </div>

          <div className="flex flex-col gap-2">
            <NativeSelect
              aria-label={t`Account`}
              value={chosen}
              onChange={(event) => {
                const nextId = event.target.value;
                setAccountId(nextId);
                setContactId("");
                setExtraAccountIds((prev) => prev.filter((id) => id !== nextId));
                setWhatsappResult(null);
                onAccountChange?.(nextId);
              }}
            >
              {accounts.map((account) => (
                <NativeSelectOption
                  key={account.id}
                  value={account.id}
                  disabled={account.reachable === false}
                >
                  {account.reachable === false
                    ? t`${account.name} · no contact to reach`
                    : account.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>

            {reachableOthers.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  data-testid="sequence-multi-account-toggle"
                  onClick={() => setShowMultiAccount((prev) => !prev)}
                  className="self-start text-xs text-muted-foreground transition-colors hover:text-foreground"
                >
                  {extraAccountIds.length > 0
                    ? t`+${extraAccountIds.length} more accounts selected`
                    : t`+ Apply to more accounts`}
                </button>
                {showMultiAccount ? (
                  <div className="flex max-h-28 flex-wrap gap-1.5 overflow-auto rounded-lg border border-border bg-muted/20 p-2">
                    {reachableOthers.map((acc) => {
                      const picked = extraAccountIds.includes(acc.id);
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() =>
                            setExtraAccountIds((prev) =>
                              picked ? prev.filter((id) => id !== acc.id) : [...prev, acc.id],
                            )
                          }
                          className={cn(
                            "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                            picked
                              ? "border-foreground bg-foreground text-background"
                              : "border-border bg-card text-foreground hover:bg-muted",
                          )}
                        >
                          {acc.name}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {contacts.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect
                aria-label={t`Contact`}
                value={contactId}
                onChange={(event) => {
                  setContactId(event.target.value);
                  setWhatsappResult(null);
                }}
                className="min-w-0 flex-1"
              >
                <NativeSelectOption value="">{t`Any contact`}</NativeSelectOption>
                {contacts.map((contact) => (
                  <NativeSelectOption key={contact.id} value={contact.id}>
                    {contact.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              {currentStep.channel === "whatsapp" &&
              selectedContact?.phone &&
              onValidateWhatsapp ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={checkingWhatsapp}
                  onClick={() => void validateWhatsappPhone()}
                >
                  {checkingWhatsapp ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  <Trans>Validate WhatsApp</Trans>
                </Button>
              ) : null}
            </div>
          ) : null}

          {whatsappResult ? (
            <p className="flex items-center gap-1.5 text-xs">
              {whatsappResult.status === "valid" ? (
                <>
                  <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
                  <span className="text-success">
                    {t`Valid WhatsApp number`} ({whatsappResult.identifier})
                  </span>
                </>
              ) : whatsappResult.status === "unavailable" || whatsappResult.status === "invalid" ? (
                <>
                  <ShieldAlert className="size-3.5 text-destructive" aria-hidden="true" />
                  <span className="text-destructive">
                    {whatsappResult.status === "invalid"
                      ? t`Invalid phone number format`
                      : t`This WhatsApp number is not registered on WhatsApp`}
                  </span>
                </>
              ) : (
                <>
                  <ShieldAlert className="size-3.5 text-warning" aria-hidden="true" />
                  <span className="text-warning">{t`Connect WhatsApp first to validate numbers`}</span>
                </>
              )}
            </p>
          ) : null}

          <Input
            aria-label={t`Name`}
            placeholder={t`Name`}
            maxLength={SEQUENCE_NAME_MAX_LENGTH}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />

          {/* Step selector bar */}
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
            {steps.map((step, index) => (
              <button
                key={`step-tab-${index}`}
                type="button"
                onClick={() => setActiveStepIndex(index)}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                  safeStepIndex === index
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {step.title.trim() ? `${index + 1}. ${step.title.trim()}` : t`Step ${index + 1}`}
              </button>
            ))}
            <button
              type="button"
              data-testid="sequence-add-step"
              onClick={addStep}
              className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:border-foreground/50 hover:text-foreground"
            >
              <Plus className="size-3" aria-hidden="true" />
              <Trans>Add step</Trans>
            </button>
            {steps.length > 1 ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t`Remove step`}
                onClick={() => removeStep(safeStepIndex)}
                className="ml-auto text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2">
            <NativeSelect
              aria-label={t`Channel`}
              value={currentStep.channel}
              onChange={(event) => {
                updateStep(safeStepIndex, { channel: event.target.value as SequenceChannel });
                setWhatsappResult(null);
              }}
              className="min-w-0 flex-1"
            >
              {SEQUENCE_CHANNELS.map((item) => (
                <NativeSelectOption key={item} value={item}>
                  {channels[item]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {currentStep.channel === "linkedin" ? (
              <NativeSelect
                aria-label={t`LinkedIn type`}
                value={currentStep.linkedinKind}
                onChange={(event) =>
                  updateStep(safeStepIndex, { linkedinKind: event.target.value as LinkedinKind })
                }
                className="min-w-0 flex-1"
              >
                {LINKEDIN_KINDS.map((kind) => (
                  <NativeSelectOption key={kind} value={kind}>
                    {kinds[kind]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : null}
            {safeStepIndex > 0 ? (
              <Input
                type="number"
                min={0}
                max={30}
                aria-label={t`Wait days`}
                value={String(currentStep.delayDays)}
                onChange={(event) =>
                  updateStep(safeStepIndex, {
                    delayDays: Math.max(
                      0,
                      Math.min(30, Number.parseInt(event.target.value, 10) || 0),
                    ),
                  })
                }
                className="w-24"
                title={t`Business days after previous step`}
              />
            ) : null}
          </div>

          <Input
            aria-label={t`Title`}
            placeholder={t`First touch`}
            maxLength={120}
            value={currentStep.title}
            onChange={(event) => updateStep(safeStepIndex, { title: event.target.value })}
          />
          {currentStep.channel === "email" ? (
            <Input
              aria-label={t`Subject`}
              placeholder={t`Subject`}
              maxLength={200}
              value={currentStep.subject}
              onChange={(event) => updateStep(safeStepIndex, { subject: event.target.value })}
            />
          ) : null}
          {needsBody ? (
            <Textarea
              aria-label={t`Message`}
              placeholder={t`Message`}
              rows={4}
              value={currentStep.body}
              onChange={(event) => updateStep(safeStepIndex, { body: event.target.value })}
            />
          ) : null}
          {failed ? (
            <p role="alert" className="text-[13px] text-destructive">
              <Trans>Couldn't do it. Try again.</Trans>
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={!ready || saving}>
              <Trans>Create</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
