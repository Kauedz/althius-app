// @vitest-environment jsdom

import type { CallAnalysis, Contact, Interaction } from "@althius/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
    "message" in parts
      ? parts.message
      : parts.reduce(
          (text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`,
          "",
        );
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

import { InteractionTimeline } from "./interaction-timeline";

const contact: Contact = {
  id: "c-1",
  accountId: "acc-1",
  accountName: "Acme Cargas",
  name: "Rita Souza",
  role: "CFO",
  email: "rita@acme.test",
  phone: "(11) 91234-5678",
  linkedinUrl: null,
  committeeRole: null,
  committeeStatus: null,
  createdAt: "",
};

const baseAnalysis = (overrides: Partial<CallAnalysis> = {}): CallAnalysis => ({
  id: "ca-1",
  interactionId: "call-1",
  transcriptStatus: "completed",
  transcript: "Rita pediu proposta de 15 licenças até quinta-feira.",
  transcriptError: null,
  transcribedAt: "2026-11-23T12:01:00.000Z",
  summaryStatus: "completed",
  summary: "Rita Souza pediu proposta para 15 licenças até quinta-feira.",
  actionItems: ["Enviar proposta até quinta-feira"],
  suggestedNote: "Ligação com Rita: enviar proposta de 15 licenças até quinta.",
  suggestedNextStep: "Enviar proposta até quinta-feira",
  meetingAgreed: true,
  followUpDraft: {
    channel: "whatsapp",
    subject: null,
    body: "Oi Rita, conforme combinamos na ligação, te envio a proposta até quinta.",
  },
  followUpSequenceId: "seq-draft-1",
  summaryError: null,
  summaryModel: "openai/gpt-4o-mini",
  summarizedAt: "2026-11-23T12:02:00.000Z",
  noteStatus: "pending",
  acceptedNoteId: null,
  updatedAt: "2026-11-23T12:02:00.000Z",
  ...overrides,
});

const callInteraction = (overrides: Partial<Interaction> = {}): Interaction => ({
  id: "call-1",
  accountId: "acc-1",
  contactId: "c-1",
  kind: "call",
  channel: "phone",
  occurredAt: "2026-11-23T12:00:00.000Z",
  note: null,
  origin: "manual",
  audio: { durationMs: 42_000 },
  callAnalysis: baseAnalysis(),
  ...overrides,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function renderTimeline(props: Partial<Parameters<typeof InteractionTimeline>[0]> = {}) {
  act(() =>
    root.render(
      <MemoryRouter>
        <InteractionTimeline
          interactions={[callInteraction()]}
          contacts={[contact]}
          defaultExpandCalls
          {...props}
        />
      </MemoryRouter>,
    ),
  );
}

describe("Call intelligence in InteractionTimeline", () => {
  it("shows transcript, summary, action items, approval link, and lets the user accept or edit the suggested note", async () => {
    const onAcceptNote = vi.fn(async () => ({}));
    const onDiscardNote = vi.fn(async () => ({}));
    const onApplyNextStep = vi.fn(async () => ({}));

    renderTimeline({
      callActions: { onAcceptNote, onDiscardNote, onApplyNextStep },
    });

    expect(container.querySelector('[data-testid="call-summary"]')?.textContent).toContain(
      "Rita Souza pediu proposta para 15 licenças",
    );
    expect(container.querySelector('[data-testid="call-action-items"]')?.textContent).toContain(
      "Enviar proposta até quinta-feira",
    );
    expect(container.querySelector('[data-testid="call-meeting-agreed"]')).not.toBeNull();
    expect(
      container.querySelector('[data-testid="call-followup-link"]')?.getAttribute("href"),
    ).toBe("/app/sequencias/seq-draft-1");

    // Expand full transcript.
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="call-transcript-toggle"]')?.click();
    });
    expect(container.querySelector('[data-testid="call-transcript"]')?.textContent).toContain(
      "Rita pediu proposta de 15 licenças até quinta-feira.",
    );

    // Accept suggested note -> creates AccountNote via callback.
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="call-accept-note"]')?.click();
    });
    expect(onAcceptNote).toHaveBeenCalledWith({ interactionId: "call-1" });

    // Apply suggested next step.
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="call-apply-next-step"]')?.click();
    });
    expect(onApplyNextStep).toHaveBeenCalledWith("Enviar proposta até quinta-feira");
  });

  it("lets the user edit and save or discard the suggested note", async () => {
    const onAcceptNote = vi.fn(async () => ({}));
    const onDiscardNote = vi.fn(async () => ({}));

    renderTimeline({ callActions: { onAcceptNote, onDiscardNote } });

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="call-edit-note"]')?.click();
    });
    const textarea = container.querySelector<HTMLTextAreaElement>("textarea");
    expect(textarea).not.toBeNull();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    act(() => {
      setter?.call(textarea, "Nota revisada manualmente");
      textarea?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="call-save-edited-note"]')?.click();
    });
    expect(onAcceptNote).toHaveBeenCalledWith({
      interactionId: "call-1",
      body: "Nota revisada manualmente",
    });

    renderTimeline({ callActions: { onAcceptNote, onDiscardNote } });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="call-discard-note"]')?.click();
    });
    expect(onDiscardNote).toHaveBeenCalledWith("call-1");
  });

  it("shows the local transcript and a clear connect-model prompt when no client model is configured", () => {
    renderTimeline({
      interactions: [
        callInteraction({
          callAnalysis: baseAnalysis({
            summaryStatus: "no_model",
            summary: null,
            actionItems: [],
            suggestedNote: null,
            followUpDraft: null,
            followUpSequenceId: null,
            meetingAgreed: null,
            summaryError: "no_model",
          }),
        }),
      ],
      callActions: { onReprocess: vi.fn(async () => ({})) },
    });

    expect(container.querySelector('[data-testid="call-summary-no-model"]')?.textContent).toContain(
      "Connect a model in Settings → Models to summarize this call.",
    );
    expect(
      container.querySelector('[data-testid="call-transcript-preview"]')?.textContent,
    ).toContain("Rita pediu proposta");
  });

  it("shows transcription error cleanly without breaking the timeline entry", () => {
    renderTimeline({
      interactions: [
        callInteraction({
          callAnalysis: baseAnalysis({
            transcriptStatus: "failed",
            transcript: null,
            transcriptError: "Voice server unavailable",
            summaryStatus: "skipped",
            summary: null,
            actionItems: [],
            suggestedNote: null,
            followUpDraft: null,
            followUpSequenceId: null,
          }),
        }),
      ],
      callActions: { onReprocess: vi.fn(async () => ({})) },
    });

    expect(
      container.querySelector('[data-testid="call-transcript-failed"]')?.textContent,
    ).toContain("Could not transcribe this audio.");
  });

  it("renders a call without audio normally and offers attaching audio", () => {
    renderTimeline({
      interactions: [
        callInteraction({
          audio: null,
          callAnalysis: null,
          note: "Ligação breve sem gravação.",
        }),
      ],
      callActions: { onUploadAudio: vi.fn(async () => ({})) },
    });

    expect(container.textContent).toContain("Ligação breve sem gravação.");
    expect(container.querySelector('[data-testid="call-audio-upload-button"]')).not.toBeNull();
  });
});
