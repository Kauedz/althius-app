// Textos dos modelos: pt-BR copiado do OpenBot (packages/i18n/src/messages/pt/workflow.ts,
// workflow.canvas.start.* e workflow.template.*), via catálogo Lingui do Althius. Os modelos do Althius
// ("Seguir sinais", "Cadência") têm textos novos.
import { useLingui } from "@lingui/react/macro";
import type { TemplateTextKey } from "./workflow-templates";

export function useTemplateTexts(): (key: TemplateTextKey) => string {
  const { t } = useLingui();
  const texts: Record<TemplateTextKey, string> = {
    "morningBrief.title": t`Morning brief`,
    "morningBrief.brief": t`Every morning at 08:00, get 5 lines of news on your topics.`,
    "morningBrief.task": t`Find news from the last day about these topics: AI, startups. Write the 5 most important items, one line each, with a link.`,
    "weeklyReport.title": t`Weekly report`,
    "weeklyReport.brief": t`Every Friday at 16:00, sum up the week. You approve it before it is sent.`,
    "weeklyReport.task": t`Sum up what the team did this week: finished work, open problems and next steps. Use short lists.`,
    "weeklyReport.question": t`Send this weekly report?`,
    "priceWatch.title": t`Price watch`,
    "priceWatch.brief": t`Every morning at 09:00, check a product price. Get a notification when it is below your limit.`,
    "priceWatch.task": t`Open this product page and read the price: https://example.com/product. Write only the price and the link.`,
    "priceWatch.rule": t`The price is less than 100.`,
    "priceWatch.alert": t`Price drop`,
    "followSignals.title": t`Follow signals`,
    "followSignals.brief": t`When a company you follow shows a signal, get a short summary and a notification.`,
    "followSignals.task": t`Read the signal that came in. Explain in 3 short lines what happened at the company and what it means for a sale.`,
    "cadence.title": t`Cadence`,
    "cadence.brief": t`LinkedIn invite, message after it is accepted, and a second try if not. You see when someone replies.`,
    "cadence.invite": t`LinkedIn invite`,
    "cadence.accepted": t`Invite accepted?`,
    "cadence.message": t`LinkedIn message`,
    "cadence.replied": t`Replied?`,
    "cadence.handoff": t`Tell me: they replied`,
    "cadence.retry": t`Second try`,
  };
  return (key) => texts[key];
}
