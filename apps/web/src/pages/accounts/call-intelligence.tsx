import type {
  AcceptCallNoteInput,
  CallAnalysis,
  Interaction,
  QueueCallFollowUpInput,
} from "@althius/contracts";
import { ACCOUNT_NOTE_MAX_LENGTH } from "@althius/contracts";
import { Badge, Button, cn, Spinner, Textarea } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  AlertCircle,
  ArrowUpRight,
  CalendarCheck,
  Check,
  ChevronDown,
  FileAudio,
  FileText,
  Pencil,
  RefreshCw,
  Send,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import type { ChangeEvent } from "react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { VoiceNote } from "./voice-note";

export interface CallIntelligenceActions {
  onAcceptNote?: (input: AcceptCallNoteInput) => Promise<unknown>;
  onDiscardNote?: (interactionId: string) => Promise<unknown>;
  onReprocess?: (interactionId: string) => Promise<unknown>;
  onQueueFollowUp?: (input: QueueCallFollowUpInput) => Promise<unknown>;
  onApplyNextStep?: (note: string) => Promise<unknown>;
  onUploadAudio?: (interactionId: string, file: File) => Promise<unknown>;
}

/** Whether an interaction carries call intelligence state or an audio recording to display. */
export function hasCallIntelligenceContent(
  interaction: Pick<Interaction, "audio" | "callAnalysis">,
): boolean {
  return Boolean(interaction.audio || interaction.callAnalysis);
}

/**
 * Displays local Whisper transcription, client-model call summary, action items,
 * and human-confirmed actions (accept/edit/discard AccountNote, set next step,
 * and queue prospect follow-up drafts in Approvals without auto-sending).
 */
export function CallIntelligenceCard({
  interactionId,
  kind,
  audio,
  analysis,
  archived = false,
  actions,
  showPlayer = true,
  compact = false,
}: {
  interactionId: string;
  kind: Interaction["kind"];
  audio?: Interaction["audio"] | null;
  analysis?: CallAnalysis | null;
  archived?: boolean;
  actions?: CallIntelligenceActions;
  showPlayer?: boolean;
  compact?: boolean;
}) {
  const { t } = useLingui();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [nextStepSaved, setNextStepSaved] = useState(false);

  async function run(tag: string, fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(tag);
    setErrorText(null);
    try {
      await fn();
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : t`Couldn't complete this action.`);
    } finally {
      setBusy(null);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !actions?.onUploadAudio) return;
    void run("upload", () => actions.onUploadAudio!(interactionId, file));
  }

  const canAttach = kind === "call" && !audio && !archived && Boolean(actions?.onUploadAudio);
  const hasAnalysis = Boolean(analysis && analysis.transcriptStatus !== "no_audio");

  if (!audio && !hasAnalysis && !canAttach) return null;

  const noteSource = analysis?.suggestedNote ?? analysis?.summary ?? "";
  const showSuggestedNote = analysis?.summaryStatus === "completed" && Boolean(noteSource.trim());

  return (
    <div
      data-testid="call-intelligence-card"
      data-interaction-id={interactionId}
      className={cn(
        "mt-2 flex flex-col gap-2.5 rounded-lg border border-border bg-card/80 text-xs",
        compact ? "p-2.5" : "p-3",
      )}
    >
      {audio && showPlayer ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <VoiceNote interactionId={interactionId} durationMs={audio.durationMs} />
          {!archived &&
          actions?.onReprocess &&
          analysis &&
          (analysis.transcriptStatus === "failed" || analysis.summaryStatus === "failed") ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy !== null}
              onClick={() => void run("reprocess", () => actions.onReprocess!(interactionId))}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <Trans>Try again</Trans>
            </Button>
          ) : null}
        </div>
      ) : null}

      {canAttach ? (
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            className="sr-only"
            aria-label={t`Attach call audio`}
            data-testid="call-audio-upload-input"
            onChange={handleFileChange}
          />
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={busy !== null}
            data-testid="call-audio-upload-button"
            onClick={() => fileInputRef.current?.click()}
          >
            {busy === "upload" ? (
              <Spinner aria-hidden="true" />
            ) : (
              <Upload size={12} aria-hidden="true" />
            )}
            <Trans>Attach call audio</Trans>
          </Button>
          <span className="text-[11px] text-muted-foreground">
            <Trans>Local Whisper transcription + summary with your connected model</Trans>
          </span>
        </div>
      ) : null}

      {analysis &&
      (analysis.transcriptStatus === "pending" || analysis.transcriptStatus === "processing") ? (
        <div
          data-testid="call-transcript-pending"
          className="flex items-center gap-2 text-muted-foreground"
        >
          <Spinner aria-hidden="true" />
          <span>
            <Trans>Transcribing call audio…</Trans>
          </span>
        </div>
      ) : null}

      {analysis && analysis.transcriptStatus === "failed" ? (
        <div
          data-testid="call-transcript-failed"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-destructive"
        >
          <span className="flex items-center gap-1.5">
            <AlertCircle size={13} aria-hidden="true" />
            <Trans>Could not transcribe this audio.</Trans>
          </span>
          {!archived && actions?.onReprocess ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy !== null}
              onClick={() => void run("reprocess", () => actions.onReprocess!(interactionId))}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <Trans>Try again</Trans>
            </Button>
          ) : null}
        </div>
      ) : null}

      {analysis && analysis.transcriptStatus === "completed" ? (
        <>
          {analysis.summaryStatus === "pending" || analysis.summaryStatus === "processing" ? (
            <div
              data-testid="call-summary-pending"
              className="flex items-center gap-2 text-muted-foreground"
            >
              <Spinner aria-hidden="true" />
              <span>
                <Trans>Generating summary…</Trans>
              </span>
            </div>
          ) : null}

          {analysis.summaryStatus === "no_model" ? (
            <div
              data-testid="call-summary-no-model"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-border bg-muted/30 px-2.5 py-2 text-muted-foreground"
            >
              <span className="flex items-center gap-1.5">
                <Sparkles size={13} aria-hidden="true" />
                <Trans>Connect a model in Settings → Models to summarize this call.</Trans>
              </span>
              {!archived && actions?.onReprocess ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={busy !== null}
                  onClick={() => void run("reprocess", () => actions.onReprocess!(interactionId))}
                >
                  <RefreshCw size={12} aria-hidden="true" />
                  <Trans>Generate summary</Trans>
                </Button>
              ) : null}
            </div>
          ) : null}

          {analysis.summaryStatus === "failed" ? (
            <div
              data-testid="call-summary-failed"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-destructive"
            >
              <span className="flex items-center gap-1.5">
                <AlertCircle size={13} aria-hidden="true" />
                <Trans>Could not generate summary.</Trans>
              </span>
              {!archived && actions?.onReprocess ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={busy !== null}
                  onClick={() => void run("reprocess", () => actions.onReprocess!(interactionId))}
                >
                  <RefreshCw size={12} aria-hidden="true" />
                  <Trans>Try again</Trans>
                </Button>
              ) : null}
            </div>
          ) : null}

          {analysis.summaryStatus === "completed" && analysis.summary ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  <Sparkles size={12} aria-hidden="true" />
                  <Trans>Call summary</Trans>
                </span>
                {analysis.meetingAgreed === true ? (
                  <Badge
                    variant="outline"
                    data-testid="call-meeting-agreed"
                    className="gap-1 text-[11px]"
                  >
                    <CalendarCheck size={11} aria-hidden="true" />
                    <Trans>Meeting agreed — consider updating stage</Trans>
                  </Badge>
                ) : null}
              </div>

              <p
                data-testid="call-summary"
                className="text-[13px] leading-relaxed whitespace-pre-line text-foreground/95"
              >
                {analysis.summary}
              </p>

              {analysis.actionItems.length > 0 ? (
                <div data-testid="call-action-items" className="space-y-1">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    <Trans>Action items</Trans>
                  </p>
                  <ul className="list-disc space-y-0.5 pl-4 text-[12px] text-foreground/90">
                    {analysis.actionItems.map((item, index) => (
                      <li key={`${index}-${item.slice(0, 24)}`}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {analysis.suggestedNextStep ? (
                <div
                  data-testid="call-suggested-next-step"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/25 px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-medium text-foreground">
                      <Trans>Suggested next step:</Trans>
                    </span>{" "}
                    <span className="text-muted-foreground">{analysis.suggestedNextStep}</span>
                  </div>
                  {!archived && actions?.onApplyNextStep ? (
                    nextStepSaved ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Check size={12} aria-hidden="true" />
                        <Trans>Next step saved</Trans>
                      </span>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={busy !== null}
                        data-testid="call-apply-next-step"
                        onClick={() =>
                          void run("next-step", async () => {
                            await actions.onApplyNextStep!(analysis.suggestedNextStep!);
                            setNextStepSaved(true);
                          })
                        }
                      >
                        <Trans>Set next step</Trans>
                      </Button>
                    )
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {showSuggestedNote ? (
            <div
              data-testid="call-suggested-note"
              className="flex flex-col gap-2 rounded-md border border-border bg-muted/20 p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  <FileText size={12} aria-hidden="true" />
                  <Trans>Suggested account note</Trans>
                </span>
                {analysis.noteStatus === "accepted" ? (
                  <Badge
                    variant="secondary"
                    data-testid="call-note-accepted"
                    className="gap-1 text-[11px]"
                  >
                    <Check size={11} aria-hidden="true" />
                    <Trans>Note saved to account</Trans>
                  </Badge>
                ) : analysis.noteStatus === "discarded" ? (
                  <span
                    data-testid="call-note-discarded"
                    className="text-[11px] text-muted-foreground"
                  >
                    <Trans>Suggested note discarded</Trans>
                  </span>
                ) : null}
              </div>

              {editingNote ? (
                <div className="flex flex-col gap-2">
                  <Textarea
                    aria-label={t`Edit suggested account note`}
                    value={noteDraft}
                    maxLength={ACCOUNT_NOTE_MAX_LENGTH}
                    rows={3}
                    onChange={(event) => setNoteDraft(event.target.value)}
                    className="text-xs"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      disabled={busy !== null || !noteDraft.trim()}
                      data-testid="call-save-edited-note"
                      onClick={() =>
                        void run("accept-note", async () => {
                          await actions?.onAcceptNote?.({
                            interactionId,
                            body: noteDraft.trim(),
                          });
                          setEditingNote(false);
                        })
                      }
                    >
                      <Check size={12} aria-hidden="true" />
                      <Trans>Save note</Trans>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setEditingNote(false)}
                    >
                      <Trans>Cancel</Trans>
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-[12px] leading-relaxed whitespace-pre-line text-muted-foreground">
                    {noteSource}
                  </p>
                  {analysis.noteStatus === "pending" && !archived && actions?.onAcceptNote ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        disabled={busy !== null}
                        data-testid="call-accept-note"
                        onClick={() =>
                          void run("accept-note", () => actions.onAcceptNote!({ interactionId }))
                        }
                      >
                        <Check size={12} aria-hidden="true" />
                        <Trans>Accept note</Trans>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={busy !== null}
                        data-testid="call-edit-note"
                        onClick={() => {
                          setNoteDraft(noteSource);
                          setEditingNote(true);
                        }}
                      >
                        <Pencil size={12} aria-hidden="true" />
                        <Trans>Edit</Trans>
                      </Button>
                      {actions.onDiscardNote ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={busy !== null}
                          data-testid="call-discard-note"
                          onClick={() =>
                            void run("discard-note", () => actions.onDiscardNote!(interactionId))
                          }
                        >
                          <X size={12} aria-hidden="true" />
                          <Trans>Discard</Trans>
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}

          {analysis.followUpDraft ? (
            <div
              data-testid="call-followup-draft"
              className="flex flex-col gap-1.5 rounded-md border border-dashed border-border bg-muted/15 p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  <Send size={12} aria-hidden="true" />
                  <Trans>Suggested follow-up draft</Trans>
                </span>
                {analysis.followUpSequenceId ? (
                  <Link
                    to={`/app/sequencias/${analysis.followUpSequenceId}`}
                    data-testid="call-followup-link"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-foreground hover:underline"
                  >
                    <Trans>Review in Approvals</Trans>
                    <ArrowUpRight size={12} aria-hidden="true" />
                  </Link>
                ) : !archived && actions?.onQueueFollowUp ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={busy !== null}
                    data-testid="call-queue-followup"
                    onClick={() =>
                      void run("followup", () => actions.onQueueFollowUp!({ interactionId }))
                    }
                  >
                    <Trans>Send draft to Approvals</Trans>
                  </Button>
                ) : null}
              </div>
              <p className="text-[12px] leading-relaxed whitespace-pre-line text-muted-foreground">
                {analysis.followUpDraft.body}
              </p>
              <p className="text-[11px] text-muted-foreground">
                <Trans>Follow-ups always wait in Approvals and are never sent automatically.</Trans>
              </p>
            </div>
          ) : null}

          {analysis.transcript ? (
            <div className="border-t border-border/60 pt-2">
              <button
                type="button"
                aria-expanded={transcriptOpen}
                data-testid="call-transcript-toggle"
                onClick={() => setTranscriptOpen((open) => !open)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 text-left text-[11px] font-medium text-muted-foreground hover:text-foreground"
              >
                <span className="inline-flex items-center gap-1">
                  <FileAudio size={12} aria-hidden="true" />
                  <Trans>Transcript</Trans>
                </span>
                <ChevronDown
                  size={13}
                  aria-hidden="true"
                  className={cn("transition-transform", transcriptOpen && "rotate-180")}
                />
              </button>
              {transcriptOpen ? (
                <p
                  data-testid="call-transcript"
                  className="mt-1.5 max-h-48 overflow-y-auto rounded bg-muted/25 p-2 text-[12px] leading-relaxed whitespace-pre-wrap text-foreground/90"
                >
                  {analysis.transcript}
                </p>
              ) : (
                <p
                  data-testid="call-transcript-preview"
                  className="mt-1 line-clamp-2 text-[12px] text-muted-foreground"
                >
                  {analysis.transcript}
                </p>
              )}
            </div>
          ) : null}
        </>
      ) : null}

      {errorText ? (
        <p role="alert" className="text-[12px] text-destructive">
          {errorText}
        </p>
      ) : null}
    </div>
  );
}
