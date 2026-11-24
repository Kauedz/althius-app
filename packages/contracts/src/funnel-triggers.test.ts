import { describe, expect, it } from "vitest";
import { ApprovalQueueItemSchema } from "./approvals.js";
import { CreateRoutineInput } from "./domain.js";
import {
  AUTOPILOT_ALLOWED_EVENTS,
  DEFAULT_FUNNEL_SPACE_CONFIG,
  DEFAULT_PROSPECT_REPLY_EVENTS,
  EmitFunnelEventInputSchema,
  FUNNEL_EVENT_TYPES,
  FUNNEL_PLAYBOOK_TEMPLATES,
  FunnelSpaceConfigSchema,
  FunnelTriggerConfigSchema,
  funnelEventIdempotencyKey,
  PROSPECT_REPLY_MODES,
  ProspectReplyDraftSchema,
} from "./funnel-triggers.js";

describe("funnel-triggers contracts", () => {
  it("declares all canonical and reserved event types", () => {
    expect(FUNNEL_EVENT_TYPES).toEqual([
      "account_stage_changed",
      "signal_added",
      "sequence_no_reply",
      "inbound_reply",
      "meeting_logged",
      "meeting_booked",
      "meeting_cancelled",
      "meeting_no_show",
      "form_submitted",
    ]);
  });

  it("validates event payloads including reserved calendar and form events", () => {
    const stageEvent = EmitFunnelEventInputSchema.parse({
      spaceId: "sp_1",
      accountId: "acc_1",
      factId: "acc_1:fit->reaching_out:2026-11-22T12:00:00.000Z",
      eventType: "account_stage_changed",
      payload: { fromStage: "fit", toStage: "reaching_out" },
    });
    expect(stageEvent.eventType).toBe("account_stage_changed");

    const bookedEvent = EmitFunnelEventInputSchema.parse({
      spaceId: "sp_1",
      accountId: "acc_1",
      factId: "booking_42",
      eventType: "meeting_booked",
      payload: {
        bookingId: "booking_42",
        startsAt: "2026-11-25T14:00:00.000Z",
        title: "Conversa inicial",
      },
    });
    expect(bookedEvent.eventType).toBe("meeting_booked");

    const formEvent = EmitFunnelEventInputSchema.parse({
      spaceId: "sp_1",
      accountId: "acc_1",
      factId: "sub_99",
      eventType: "form_submitted",
      payload: {
        submissionId: "sub_99",
        formId: "form_demo",
        formName: "Diagnóstico comercial",
      },
    });
    expect(formEvent.eventType).toBe("form_submitted");
  });

  it("builds stable idempotency keys per event type and fact id", () => {
    expect(funnelEventIdempotencyKey("signal_added", " sig_123 ")).toBe("signal_added:sig_123");
    expect(funnelEventIdempotencyKey("sequence_no_reply", "step_1:3d")).toBe(
      "sequence_no_reply:step_1:3d",
    );
  });

  it("keeps outbound autopilot disabled by default in space config with suggest mode", () => {
    expect(PROSPECT_REPLY_MODES).toEqual(["off", "suggest", "autopilot"]);
    expect(AUTOPILOT_ALLOWED_EVENTS).toEqual(["inbound_reply", "sequence_no_reply"]);
    expect(DEFAULT_FUNNEL_SPACE_CONFIG).toEqual({
      enabled: true,
      autopilotSendEnabled: false,
      prospectReplyMode: "suggest",
      prospectReplyEvents: [...DEFAULT_PROSPECT_REPLY_EVENTS],
      autopilotKillSwitch: false,
      autopilotKillSwitchAt: null,
    });
    expect(FunnelSpaceConfigSchema.parse({})).toEqual({
      enabled: true,
      autopilotSendEnabled: false,
      prospectReplyMode: "suggest",
      prospectReplyEvents: [...DEFAULT_PROSPECT_REPLY_EVENTS],
      autopilotKillSwitch: false,
    });

    const draft = ProspectReplyDraftSchema.parse({
      id: "draft-1",
      spaceId: "sp_1",
      accountId: "acc_1",
      accountName: "Acme Indústria",
      accountDomain: "acme.com.br",
      contactId: "c_1",
      contactName: "Ana",
      botId: "bot_1",
      botName: "BDR",
      routineId: "rt_1",
      routineName: "Preparar resposta",
      funnelEventId: "fe_1",
      eventType: "inbound_reply",
      mode: "suggest",
      status: "pending",
      channel: "whatsapp",
      linkedinKind: "message",
      recipientName: "Ana",
      recipientAddress: "+5511999990000",
      hasSenderAccount: true,
      subject: null,
      body: "Oi Ana, podemos falar amanhã às 10h?",
      originalBody: "Oi Ana, podemos falar amanhã às 10h?",
      contextSummary: "Resposta inbound recebida",
      missingDataNote: null,
      autoReviewDecision: null,
      autoReviewReason: null,
      usedModel: true,
      modelProvider: "openai",
      modelId: "gpt-4o-mini",
      senderUserId: "u_1",
      senderUserName: "Ada",
      approvedByUserId: null,
      approvedByUserName: null,
      approvedAt: null,
      rejectedByUserId: null,
      rejectedAt: null,
      sentAt: null,
      interactionId: null,
      errorMessage: null,
      createdAt: "2026-11-23T10:00:00.000Z",
      updatedAt: "2026-11-23T10:00:00.000Z",
    });
    expect(ApprovalQueueItemSchema.parse({ kind: "prospect_draft", draft }).kind).toBe(
      "prospect_draft",
    );
  });

  it("provides all 6 editable playbook templates without CRM wording", () => {
    expect(FUNNEL_PLAYBOOK_TEMPLATES.map((t) => t.id)).toEqual([
      "propose_sequence_on_stage",
      "signal_touch_draft",
      "sequence_no_reply_nudge",
      "inbound_reply_draft",
      "meeting_followup_note",
      "form_submitted_first_touch",
    ]);
    for (const template of FUNNEL_PLAYBOOK_TEMPLATES) {
      expect(template.defaultName.toLowerCase()).not.toContain("crm");
      expect(template.defaultPrompt.toLowerCase()).not.toContain("crm");
      const parsed = FunnelTriggerConfigSchema.parse({
        event: template.event,
        ...(template.additionalEvents ? { additionalEvents: [...template.additionalEvents] } : {}),
        playbookId: template.id,
        action: template.action,
        filters: template.defaultFilters,
      });
      expect(parsed.event).toBe(template.event);
    }
  });

  it("allows creating a Routine backed solely by a funnelTrigger and blocks mixing with crons/watch", () => {
    const valid = CreateRoutineInput.safeParse({
      botId: "bot_1",
      name: "Propor cadência",
      prompt: "Propor sequência multicanal para aprovação.",
      funnelTrigger: {
        event: "account_stage_changed",
        playbookId: "propose_sequence_on_stage",
        action: "propose_sequence",
        filters: { stages: ["reaching_out"], requireNoLiveSequence: true },
      },
    });
    expect(valid.success).toBe(true);

    const mixed = CreateRoutineInput.safeParse({
      botId: "bot_1",
      name: "Inválida",
      prompt: "Teste",
      crons: ["0 9 * * *"],
      funnelTrigger: {
        event: "signal_added",
        playbookId: "signal_touch_draft",
        action: "draft_message",
      },
    });
    expect(mixed.success).toBe(false);
  });
});
