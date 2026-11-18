import * as z from "zod";
import { Id } from "./ids.js";

export const ComputerCostProviderBreakdownSchema = z.object({
  kind: z.string(),
  runs: z.number().int().nonnegative(),
  hours: z.number().nonnegative(),
  costUsd: z.number().nonnegative().nullable(),
  hasRate: z.boolean(),
});
export type ComputerCostProviderBreakdown = z.infer<typeof ComputerCostProviderBreakdownSchema>;

export const ComputerCostBotBreakdownSchema = z.object({
  botId: Id,
  botName: z.string(),
  hours: z.number().nonnegative(),
  costUsd: z.number().nonnegative().nullable(),
  approximate: z.boolean(),
});
export type ComputerCostBotBreakdown = z.infer<typeof ComputerCostBotBreakdownSchema>;

export const ComputerCostRunItemSchema = z.object({
  id: Id,
  computerId: Id,
  kind: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  endReason: z.string().nullable(),
  hours: z.number().nonnegative(),
  costUsd: z.number().nonnegative().nullable(),
  openOver6h: z.boolean(),
});
export type ComputerCostRunItem = z.infer<typeof ComputerCostRunItemSchema>;

export const ComputerCreditBudgetStatusSchema = z.object({
  budgetUsd: z.number().positive(),
  estimatedSpentUsd: z.number().nonnegative(),
  remainingUsd: z.number().nonnegative(),
  remainingPercent: z.number().min(0).max(100),
  alertPercent: z.number().min(0).max(100),
  lowCredit: z.boolean(),
  estimateOnly: z.literal(true),
});
export type ComputerCreditBudgetStatus = z.infer<typeof ComputerCreditBudgetStatusSchema>;

export const ComputerCostSummarySchema = z.object({
  monthKey: z.string(),
  estimateOnly: z.literal(true),
  totalHours: z.number().nonnegative(),
  totalCostUsd: z.number().nonnegative().nullable(),
  hoursCapMonth: z.number().nonnegative(),
  costCapUsdMonth: z.number().nonnegative(),
  byProvider: z.array(ComputerCostProviderBreakdownSchema),
  byBot: z.array(ComputerCostBotBreakdownSchema),
  openRunsOver6h: z.array(ComputerCostRunItemSchema),
  recentRuns: z.array(ComputerCostRunItemSchema),
  creditBudget: ComputerCreditBudgetStatusSchema.nullable(),
});
export type ComputerCostSummary = z.infer<typeof ComputerCostSummarySchema>;
