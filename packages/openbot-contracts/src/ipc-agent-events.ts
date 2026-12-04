// Copiado do OpenBot: packages/contracts/src/ipc-agent-events.ts (somente o discriminante `type` de AgentEvent, usado por workflowNoticeEvent).
export type AgentEvent = { type: string };

// Copiado do OpenBot: packages/contracts/src/ipc-agent-status.ts (DEFAULT_PROVIDER_ACCOUNT_ID).
export const DEFAULT_PROVIDER_ACCOUNT_ID = "default";

// Copiado do OpenBot: packages/contracts/src/ipc-queue.ts (QueueDeliveryStatus).
export const QUEUE_DELIVERY_STATUSES = [
  "queued",
  "starting",
  "running",
  "completed",
  "failed",
  "interrupted",
  "cancelled",
] as const;
export type QueueDeliveryStatus = (typeof QUEUE_DELIVERY_STATUSES)[number];
