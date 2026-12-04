// Copiado do OpenBot: src/backend/webhook-route-store.ts (webhookReceiptCutoff).

const RECEIPT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export function webhookReceiptCutoff(receivedAt: string): string {
  return new Date(Date.parse(receivedAt) - RECEIPT_RETENTION_MS).toISOString();
}
