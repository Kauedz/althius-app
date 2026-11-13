import { parseCompanyProfile } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { discoveryLinkFor, profileWithAnswers } from "./onboarding-profile";

const answers = {
  sells: "Software de gestão para transportadoras",
  activities: [
    { code: "4930202", title: "Transporte rodoviário de carga" },
    { code: "5211799", title: "Depósitos de mercadorias" },
  ],
  state: "SP",
};

describe("the answers of the onboarding in the company profile", () => {
  it("records what is sold as the product, and who buys as the ICP", () => {
    const profile = parseCompanyProfile(profileWithAnswers("", answers));
    expect(profile.nodes.product).toEqual([{ text: "Software de gestão para transportadoras" }]);
    expect(profile.nodes.icp).toEqual([
      {
        label: "Atividade",
        text: "Transporte rodoviário de carga, Depósitos de mercadorias",
      },
      { label: "Região", text: "São Paulo" },
    ]);
  });

  it("keeps what the profile already held and does not repeat an answer", () => {
    const first = profileWithAnswers("", answers);
    const again = parseCompanyProfile(profileWithAnswers(first, answers));
    expect(again.nodes.product).toHaveLength(1);
    expect(again.nodes.icp).toHaveLength(2);
  });

  it("says Brazil when no state was chosen, and leaves the product out when nothing was said", () => {
    const profile = parseCompanyProfile(
      profileWithAnswers("", { sells: " ", activities: [], state: "" }),
    );
    expect(profile.nodes.product).toEqual([]);
    expect(profile.nodes.icp).toEqual([{ label: "Região", text: "Brasil" }]);
  });
});

describe("where the Discovery opens after the onboarding", () => {
  it("carries the activities and the state", () => {
    expect(discoveryLinkFor(answers)).toBe(
      "/app/contas?tab=discovery&cnae=4930202&cnae=5211799&state=SP",
    );
    expect(discoveryLinkFor({ activities: [], state: "" })).toBe("/app/contas?tab=discovery");
  });
});
