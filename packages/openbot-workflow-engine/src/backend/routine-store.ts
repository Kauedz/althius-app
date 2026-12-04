// Copiado do OpenBot: src/backend/routine-store.ts (somente o tipo ReceivedWebhookEvent; o resto do arquivo é o armazenamento de rotinas do app desktop).
import type { EventJsonValue } from "@openbot/contracts/ipc-events";
import type { WebhookEventFile } from "./webhook-trigger";

export interface ReceivedWebhookEvent {
  deliveryId: string;
  eventType: string;
  data: EventJsonValue;
  occurredAt: string;
  receivedAt: string;
  dataFile?: WebhookEventFile;
}

