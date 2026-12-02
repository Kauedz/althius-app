import type { CustomSignalDefinition, CustomSignalSourceKind } from "@althius/contracts";
import { CUSTOM_SIGNAL_SOURCE_KINDS } from "@althius/contracts";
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
import { Network } from "lucide-react";
import type { FormEvent } from "react";
import { useState } from "react";

export type CreateCustomSignalFormValues = {
  name: string;
  description: string | null;
  sources: CustomSignalSourceKind[];
  keywords: string[];
  rubricPrompt: string;
  watchUrl: string | null;
  scheduleCron: string | null;
};

/** Modal for creating a user-defined custom buying signal backed by `rpc.customSignals.create`. */
export function CustomSignalDialog({
  open,
  onOpenChange,
  onCreate,
  onCreateAndOpenAutomation,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (values: CreateCustomSignalFormValues) => Promise<CustomSignalDefinition>;
  onCreateAndOpenAutomation?: (values: CreateCustomSignalFormValues) => Promise<void>;
}) {
  const { t } = useLingui();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sources, setSources] = useState<CustomSignalSourceKind[]>(["open_web"]);
  const [keywordsText, setKeywordsText] = useState("");
  const [rubricPrompt, setRubricPrompt] = useState("");
  const [watchUrl, setWatchUrl] = useState("");
  const [scheduleCron, setScheduleCron] = useState("0 9 * * 1-5");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const sourceLabels: Record<CustomSignalSourceKind, string> = {
    open_web: t`Open web (Dual-Engine)`,
    pncp: t`PNCP (Public contracts)`,
    bndes: t`BNDES (Financing)`,
    page_watch: t`Monitor URL`,
    webhook: t`Webhook`,
  };

  function toggleSource(kind: CustomSignalSourceKind) {
    setSources((prev) =>
      prev.includes(kind)
        ? prev.length > 1
          ? prev.filter((item) => item !== kind)
          : prev
        : [...prev, kind],
    );
  }

  function buildValues(): CreateCustomSignalFormValues {
    const keywords = keywordsText
      .split(/[,;\n]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 25);
    return {
      name: name.trim(),
      description: description.trim() || null,
      sources,
      keywords,
      rubricPrompt: rubricPrompt.trim(),
      watchUrl: sources.includes("page_watch") && watchUrl.trim() ? watchUrl.trim() : null,
      scheduleCron: scheduleCron || null,
    };
  }

  const ready =
    name.trim().length > 0 &&
    sources.length > 0 &&
    (!sources.includes("page_watch") || watchUrl.trim().length > 0);

  function reset() {
    setName("");
    setDescription("");
    setSources(["open_web"]);
    setKeywordsText("");
    setRubricPrompt("");
    setWatchUrl("");
    setScheduleCron("0 9 * * 1-5");
    setFailed(false);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await onCreate(buildValues());
      reset();
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateWithAutomation() {
    if (!ready || saving || !onCreateAndOpenAutomation) return;
    setSaving(true);
    setFailed(false);
    try {
      await onCreateAndOpenAutomation(buildValues());
      reset();
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <Trans>Create custom signal</Trans>
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <Input
            aria-label={t`Signal name`}
            placeholder={t`e.g. New distribution center or ERP migration`}
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Input
            aria-label={t`Description`}
            placeholder={t`Short description (optional)`}
            maxLength={500}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              <Trans>Sources</Trans>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {CUSTOM_SIGNAL_SOURCE_KINDS.map((kind) => {
                const active = sources.includes(kind);
                return (
                  <button
                    key={kind}
                    type="button"
                    data-testid={`custom-signal-source-${kind}`}
                    onClick={() => toggleSource(kind)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs transition-colors",
                      active
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-card text-foreground hover:bg-muted",
                    )}
                  >
                    {sourceLabels[kind]}
                  </button>
                );
              })}
            </div>
          </div>

          {sources.includes("page_watch") ? (
            <Input
              aria-label={t`URL to monitor`}
              placeholder={t`https://example.com/news`}
              maxLength={500}
              value={watchUrl}
              onChange={(event) => setWatchUrl(event.target.value)}
            />
          ) : null}

          <Input
            aria-label={t`Keywords`}
            placeholder={t`Keywords separated by commas (e.g. warehouse, expansion, hiring)`}
            value={keywordsText}
            onChange={(event) => setKeywordsText(event.target.value)}
          />

          <Textarea
            aria-label={t`Verification criteria`}
            placeholder={t`What counts as a real signal vs. noise? (optional)`}
            rows={3}
            maxLength={1500}
            value={rubricPrompt}
            onChange={(event) => setRubricPrompt(event.target.value)}
          />

          <NativeSelect
            aria-label={t`Frequency`}
            value={scheduleCron}
            onChange={(event) => setScheduleCron(event.target.value)}
          >
            <NativeSelectOption value="0 9 * * 1-5">{t`Weekdays at 9:00`}</NativeSelectOption>
            <NativeSelectOption value="0 9 * * *">{t`Daily at 9:00`}</NativeSelectOption>
            <NativeSelectOption value="0 9 * * 1">{t`Weekly on Monday at 9:00`}</NativeSelectOption>
            <NativeSelectOption value="">{t`Manual / webhook only`}</NativeSelectOption>
          </NativeSelect>

          {failed ? (
            <p role="alert" className="text-[13px] text-destructive">
              <Trans>Could not create custom signal. Try again.</Trans>
            </p>
          ) : null}

          <DialogFooter className="flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              <Trans>Cancel</Trans>
            </Button>
            {onCreateAndOpenAutomation ? (
              <Button
                type="button"
                variant="outline"
                disabled={!ready || saving}
                data-testid="custom-signal-open-automation"
                onClick={() => void handleCreateWithAutomation()}
                className="gap-1.5"
              >
                <Network className="size-3.5" aria-hidden="true" />
                <Trans>Create & open as Automation</Trans>
              </Button>
            ) : null}
            <Button type="submit" disabled={!ready || saving} data-testid="custom-signal-submit">
              <Trans>Create signal</Trans>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
