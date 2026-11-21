import { Button, Spinner } from "@althius/ui-web";
import { useLingui } from "@lingui/react/macro";
import { Mic, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { withSpaceHeaders } from "../../lib/rpc";

function durationLabel(ms: number | null): string | null {
  if (ms === null) return null;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * A voice message the person sent. The sound loads when it is played, so a long conversation does not fetch every
 * recording; then the browser's own player takes over.
 */
export function VoiceNote({
  interactionId,
  durationMs,
}: {
  interactionId: string;
  durationMs: number | null;
}) {
  const { t } = useLingui();
  const [state, setState] = useState<"idle" | "loading" | "failed" | { url: string }>("idle");

  useEffect(
    () => () => {
      if (typeof state === "object") URL.revokeObjectURL(state.url);
    },
    [state],
  );

  async function load() {
    setState("loading");
    try {
      const response = await fetch(`/api/interactions/${encodeURIComponent(interactionId)}/audio`, {
        headers: withSpaceHeaders(),
        credentials: "include",
      });
      if (!response.ok) throw new Error(String(response.status));
      setState({ url: URL.createObjectURL(await response.blob()) });
    } catch {
      setState("failed");
    }
  }

  if (typeof state === "object") {
    // biome-ignore lint/a11y/useMediaCaption: a voice message has no captions; its transcript shows below it.
    return <audio controls autoPlay src={state.url} className="mt-1.5 h-9 w-full max-w-sm" />;
  }
  const length = durationLabel(durationMs);
  return (
    <div className="mt-1.5 flex items-center gap-2 text-[13px] text-muted-foreground">
      <Button
        variant="outline"
        size="sm"
        disabled={state === "loading"}
        onClick={() => void load()}
        aria-label={t`Play voice message`}
      >
        {state === "loading" ? <Spinner aria-hidden="true" /> : <Play aria-hidden="true" />}
        <Mic aria-hidden="true" />
        {length}
      </Button>
      {state === "failed" ? (
        <span className="text-destructive">{t`Could not load this file.`}</span>
      ) : null}
    </div>
  );
}
