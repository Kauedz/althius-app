import { toast } from "@althius/ui-web";
import { useCallback, useEffect, useRef, useState } from "react";
import { dictation } from "../../lib/dictation";

export type DictateState = "idle" | "listening" | "transcribing";

/**
 * A microphone that turns speech into text in the draft: tap to start, tap again to stop, and the words land in the
 * field to read and edit before sending. Unlike hold-to-talk it never sends. When a voice provider can transcribe it
 * is used, because it punctuates; the browser's own recognizer is the fallback.
 */
export function useDictateToDraft({
  transcribe,
  disabled,
  onText,
}: {
  transcribe?: boolean;
  disabled?: boolean;
  onText: (text: string) => void;
}) {
  const [state, setState] = useState<DictateState>("idle");
  const active = useRef(false);
  const started = useRef(false);
  const onTextRef = useRef(onText);
  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  useEffect(
    () =>
      dictation.subscribe((snapshot) => {
        if (!active.current) return;
        if (snapshot.status === "listening") started.current = true;
        setState(snapshot.status);
        if (snapshot.status !== "idle" || !started.current) return;
        active.current = false;
        started.current = false;
        setState("idle");
        if (snapshot.error) toast.error(snapshot.error, { id: "dictation-error" });
      }),
    [],
  );

  useEffect(
    () => () => {
      if (active.current) dictation.stop("cancel");
    },
    [],
  );

  const toggle = useCallback(() => {
    if (disabled) return;
    if (active.current) {
      if (state === "listening") dictation.submitHold();
      return;
    }
    active.current = true;
    started.current = false;
    setState("listening");
    void dictation.listen({
      mode: "hold",
      transcribe,
      preferServer: true,
      onFinal: (text) => onTextRef.current(text),
    });
  }, [disabled, state, transcribe]);

  return { state, toggle };
}
