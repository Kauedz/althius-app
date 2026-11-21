import { useLingui } from "@lingui/react/macro";

/**
 * Upcoming "Reforma Tributária" signals shown on the Sinais page as an "Em breve" banner and
 * carousel row. Copy only: none of these has a backend yet and the cards are not clickable.
 * Source: the Sinais Althius bot's research (Nov 2026). Swap or reorder freely; the pt-BR text
 * lives in locales/pt-BR/messages.po under the same ids. Read through `useUpcomingSignals()` so
 * the copy follows the reader's language.
 */
export type UpcomingSignal = {
  id: string;
  name: string;
  description: string;
  use: "prospecting" | "monitoring" | "both";
  wave: 1 | 2;
};

export function useUpcomingSignals(): {
  hero: { eyebrow: string; title: string; subtitle: string };
  signals: readonly UpcomingSignal[];
} {
  const { t } = useLingui();
  const hero = {
    eyebrow: t`Coming soon`,
    title: t`Coming soon: Tax Reform signals`,
    subtitle: t`Prospecting and monitoring of who is affected by IBS, CBS and the Selective Tax.`,
  };
  const signals: readonly UpcomingSignal[] = [
    {
      id: "simples-ibs-cbs-window",
      name: t`Simples in the IBS/CBS window`,
      description: t`Simples Nacional companies that sell B2B and must decide whether to move to the regular regime before the deadline.`,
      use: "prospecting",
      wave: 1,
    },
    {
      id: "accounting-firms-reform",
      name: t`Accounting firms and the reform`,
      description: t`Firms that will guide their client portfolio through the reform.`,
      use: "prospecting",
      wave: 1,
    },
    {
      id: "differentiated-regime-sector",
      name: t`Sector with a differentiated regime`,
      description: t`Sectors with a reduced rate or a specific CBS/IBS regime.`,
      use: "prospecting",
      wave: 1,
    },
    {
      id: "tax-obligation-deadline",
      name: t`Tax obligation with a deadline`,
      description: t`A new obligation with a date coming up (DeRE, national NFS-e, NFGas/NFAg).`,
      use: "monitoring",
      wave: 1,
    },
    {
      id: "reform-job-openings",
      name: t`Reform-related job openings`,
      description: t`Hiring a tax analyst or citing IBS/CBS in job openings.`,
      use: "monitoring",
      wave: 1,
    },
    {
      id: "selective-tax",
      name: t`Selective Tax`,
      description: t`Companies whose products fall under the Imposto Seletivo.`,
      use: "prospecting",
      wave: 2,
    },
    {
      id: "tax-profile",
      name: t`Tax profile`,
      description: t`Filter and prospect by the company's tax profile.`,
      use: "prospecting",
      wave: 2,
    },
    {
      id: "mei-fiscal-document",
      name: t`MEI and fiscal documents`,
      description: t`MEIs facing the new fiscal document rules.`,
      use: "prospecting",
      wave: 2,
    },
    {
      id: "reform-calendar-by-account",
      name: t`Reform calendar per account`,
      description: t`The reform milestones that apply to each account in your list.`,
      use: "monitoring",
      wave: 2,
    },
    {
      id: "rule-change-alert",
      name: t`Rule change alert`,
      description: t`A change in the rules that affects your accounts.`,
      use: "monitoring",
      wave: 2,
    },
    {
      id: "city-national-nfse",
      name: t`City joining the national NFS-e`,
      description: t`Companies in cities moving to the national NFS-e.`,
      use: "prospecting",
      wave: 2,
    },
  ];
  return { hero, signals };
}
