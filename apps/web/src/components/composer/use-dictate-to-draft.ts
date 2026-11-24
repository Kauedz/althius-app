import { toast } from "@althius/ui-web";
import { useCallback, useEffect, useRef, useState } from "react";
import { dictation } from "../../lib/dictation";

export type DictateState = "idle" | "listening" | "transcribing";

/**
 * A microphone that turns speech into text in the draft: tap to start, tap again to stop (or hold and let go), and the
 * words land in the field to read and edit before sending. Unlike hold-to-talk it never sends. When a voice provider can
 * transcribe it is used, because it punctuates; the browser's own recognizer is the fallback. `live` turns true once
 * the microphone is really open, which can be after a permission prompt.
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
  const [live, setLive] = useState(false);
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
        if (snapshot.status === "listening") {
          started.current = true;
          setLive(true);
        }
        setState(snapshot.status);
        if (snapshot.status !== "idle" || !started.current) return;
        active.current = false;
        started.current = false;
        setState("idle");
        setLive(false);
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

  const start = useCallback(() => {
    if (disabled || active.current) return;
    active.current = true;
    started.current = false;
    setLive(false);
    setState("listening");
    void dictation.listen({
      mode: "hold",
      transcribe,
      preferServer: true,
      onFinal: (text) => onTextRef.current(text),
    });
  }, [disabled, transcribe]);

  /** Stops listening and hands the words over to be written into the draft. */
  const finish = useCallback(() => {
    if (active.current && state === "listening") dictation.submitHold();
  }, [state]);

  /** Stops listening and drops what was said. */
  const cancel = useCallback(() => {
    if (!active.current) return;
    active.current = false;
    started.current = false;
    setState("idle");
    setLive(false);
    dictation.stop("cancel");
  }, []);

  const toggle = useCallback(() => {
    if (disabled) return;
    if (active.current) finish();
    else start();
  }, [disabled, finish, start]);

  return { state, live, start, finish, cancel, toggle };
}
