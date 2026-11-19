import * as z from "zod";

/**
 * One movement in the workspace's credit journal. `description` is a stable key the client translates;
 * `credits` is signed, so a spend is negative.
 */
export const CreditLedgerItemSchema = z.object({
  id: z.string(),
  at: z.string(),
  kind: z.string(),
  description: z.string(),
  credits: z.number().int(),
  botId: z.string().optional(),
  botName: z.string().optional(),
  runId: z.string().optional(),
  balanceAfter: z.number().nullable().optional(),
});
export type CreditLedgerItem = z.infer<typeof CreditLedgerItemSchema>;

export const CreditLedgerPageSchema = z.object({
  items: z.array(CreditLedgerItemSchema),
  nextCursor: z.string().nullable(),
});
export type CreditLedgerPage = z.infer<typeof CreditLedgerPageSchema>;
