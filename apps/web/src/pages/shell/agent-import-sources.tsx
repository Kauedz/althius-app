import type { LocalAiAppDetection } from "@althius/contracts";
import { GROK_BOT_PROMPT_EN, GROK_BOT_PROMPT_PT } from "@althius/core";
import { Button } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { desktopBridge } from "../../lib/desktop";

/** Button to copy the structured Grok Bot export prompt matching the active locale. */
export function GrokPromptButton({ disabled }: { disabled?: boolean }) {
  const { i18n, t } = useLingui();
  const [copied, setCopied] = useState(false);

  async function copyGrokPrompt() {
    const prompt = i18n.locale.toLowerCase().startsWith("pt")
      ? GROK_BOT_PROMPT_PT
      : GROK_BOT_PROMPT_EN;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      disabled={disabled}
      data-testid="agent-import-copy-grok"
      onClick={() => void copyGrokPrompt()}
    >
      {copied ? t`Copied Grok prompt` : t`Copy Grok Bot prompt`}
    </Button>
  );
}

/** Lists local AI app folders detected by name only; file contents load only after click. */
export function LocalAiAppsSection({
  busy,
  sectionClass,
  headingClass,
  onSelectApp,
}: {
  busy: boolean;
  sectionClass: string;
  headingClass: string;
  onSelectApp: (app: LocalAiAppDetection) => Promise<void> | void;
}) {
  const { t } = useLingui();
  const [apps, setApps] = useState<LocalAiAppDetection[]>([]);
  const agentImportBridge = desktopBridge()?.agentImport;

  useEffect(() => {
    if (!agentImportBridge) {
      setApps([]);
      return;
    }
    let active = true;
    void agentImportBridge
      .scanApps()
      .then((found) => {
        if (active) setApps(found);
      })
      .catch(() => {
        if (active) setApps([]);
      });
    return () => {
      active = false;
    };
  }, [agentImportBridge]);

  if (!agentImportBridge || apps.length === 0) return null;

  return (
    <section className={sectionClass} data-testid="agent-import-local-apps">
      <h3 className={headingClass}>{t`Apps on this computer`}</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {apps.map((app) => (
          <Button
            key={app.id}
            type="button"
            variant="outline"
            disabled={busy}
            data-testid={`agent-import-local-app-${app.id}`}
            onClick={() => void onSelectApp(app)}
          >
            {app.label}
          </Button>
        ))}
      </div>
    </section>
  );
}
