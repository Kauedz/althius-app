import type { CompanyProfileItem } from "@althius/contracts";
import { BRAZIL_STATES, parseCompanyProfile, writeCompanyProfile } from "@althius/contracts";

/** What the person answered in the onboarding: what they sell, and who buys it. */
export type BusinessAnswers = {
  sells: string;
  /** The activities of the companies that buy, as CNAE codes, with their names for the profile. */
  activities: { code: string; title: string }[];
  /** The state where they sell, "" for all of Brazil. */
  state: string;
};

const same = (a: CompanyProfileItem, b: CompanyProfileItem) =>
  `${a.label ?? ""}|${a.text}`.toLowerCase() === `${b.label ?? ""}|${b.text}`.toLowerCase();

const add = (items: CompanyProfileItem[], next: CompanyProfileItem[]) => [
  ...items,
  ...next.filter((item) => !items.some((known) => same(known, item))),
];

/**
 * The company profile (`vault/company.md`) with the answers in it: what they sell as a product, and who buys as the
 * ICP (the activities and the region). What the profile already held stays.
 */
export function profileWithAnswers(markdown: string, answers: BusinessAnswers): string {
  const profile = parseCompanyProfile(markdown);
  const sells = answers.sells.trim();
  if (sells) profile.nodes.product = add(profile.nodes.product, [{ text: sells.slice(0, 300) }]);
  const icp: CompanyProfileItem[] = [];
  if (answers.activities.length > 0) {
    icp.push({
      label: "Atividade",
      text: answers.activities
        .map((activity) => activity.title)
        .join(", ")
        .slice(0, 300),
    });
  }
  const state = BRAZIL_STATES.find((item) => item.code === answers.state);
  icp.push({ label: "Região", text: state ? state.name : "Brasil" });
  profile.nodes.icp = add(profile.nodes.icp, icp);
  return writeCompanyProfile(markdown, profile);
}

/** Where the Discovery opens after the onboarding: the activities and the state chosen, ready to search. */
export function discoveryLinkFor(answers: Pick<BusinessAnswers, "activities" | "state">): string {
  const params = new URLSearchParams({ tab: "discovery" });
  for (const activity of answers.activities) params.append("cnae", activity.code);
  if (answers.state) params.set("state", answers.state);
  return `/app/contas?${params.toString()}`;
}
