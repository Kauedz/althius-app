import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

/**
 * Upcoming "Reforma Tributária" signals shown on the Sinais page as an "Em breve" banner and
 * carousel row. Copy only: none of these has a backend yet and the cards are not clickable.
 * Source: the Sinais Althius bot's research (Nov 2026). Swap or reorder freely; the pt-BR text
 * lives in locales/pt-BR/messages.po under the same ids.
 */
export type UpcomingSignal = {
  id: string;
  name: MessageDescriptor;
  description: MessageDescriptor;
  use: "prospecting" | "monitoring" | "both";
  wave: 1 | 2;
};

export const UPCOMING_SIGNALS_HERO = {
  eyebrow: msg`Coming soon`,
  title: msg`Coming soon: Tax Reform signals`,
  subtitle: msg`Prospecting and monitoring of who is affected by IBS, CBS and the Selective Tax.`,
} as const;

export const UPCOMING_SIGNALS: readonly UpcomingSignal[] = [
  {
    id: "simples-ibs-cbs-window",
    name: msg`Simples in the IBS/CBS window`,
    description: msg`Simples Nacional companies that sell B2B and must decide whether to move to the regular regime before the deadline.`,
    use: "prospecting",
    wave: 1,
  },
  {
    id: "accounting-firms-reform",
    name: msg`Accounting firms and the reform`,
    description: msg`Firms that will guide their client portfolio through the reform.`,
    use: "prospecting",
    wave: 1,
  },
  {
    id: "differentiated-regime-sector",
    name: msg`Sector with a differentiated regime`,
    description: msg`Sectors with a reduced rate or a specific CBS/IBS regime.`,
    use: "prospecting",
    wave: 1,
  },
  {
    id: "tax-obligation-deadline",
    name: msg`Tax obligation with a deadline`,
    description: msg`A new obligation with a date coming up (DeRE, national NFS-e, NFGas/NFAg).`,
    use: "monitoring",
    wave: 1,
  },
  {
    id: "reform-job-openings",
    name: msg`Reform-related job openings`,
    description: msg`Hiring a tax analyst or citing IBS/CBS in job openings.`,
    use: "monitoring",
    wave: 1,
  },
  {
    id: "selective-tax",
    name: msg`Selective Tax`,
    description: msg`Companies whose products fall under the Imposto Seletivo.`,
    use: "prospecting",
    wave: 2,
  },
  {
    id: "tax-profile",
    name: msg`Tax profile`,
    description: msg`Filter and prospect by the company's tax profile.`,
    use: "prospecting",
    wave: 2,
  },
  {
    id: "mei-fiscal-document",
    name: msg`MEI and fiscal documents`,
    description: msg`MEIs facing the new fiscal document rules.`,
    use: "prospecting",
    wave: 2,
  },
  {
    id: "reform-calendar-by-account",
    name: msg`Reform calendar per account`,
    description: msg`The reform milestones that apply to each account in your list.`,
    use: "monitoring",
    wave: 2,
  },
  {
    id: "rule-change-alert",
    name: msg`Rule change alert`,
    description: msg`A change in the rules that affects your accounts.`,
    use: "monitoring",
    wave: 2,
  },
  {
    id: "city-national-nfse",
    name: msg`City joining the national NFS-e`,
    description: msg`Companies in cities moving to the national NFS-e.`,
    use: "prospecting",
    wave: 2,
  },
];
