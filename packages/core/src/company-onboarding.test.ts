import { emptyCompanyProfile } from "@althius/contracts";
import { describe, expect, it } from "vitest";
import { onboardingBriefing } from "./company-onboarding.js";

describe("onboardingBriefing", () => {
  it("asks for the website first when the profile is empty", () => {
    const profile = emptyCompanyProfile("Empresa Exemplo");
    const briefing = onboardingBriefing(profile);

    expect(briefing).toContain("0% completo");
    expect(briefing).toContain("Peça o site da empresa primeiro");
    expect(briefing).toContain("web_fetch");
    expect(briefing).toContain("Sales Ops");
    expect(briefing).toContain("Fit vem do ICP, não do sinal");
  });

  it("instructs to ask about Product when website is set but product is missing", () => {
    const profile = emptyCompanyProfile("Empresa Exemplo");
    profile.website = "https://exemplo.com.br";
    profile.sector = "Indústria de embalagens";

    const briefing = onboardingBriefing(profile);
    expect(briefing).toContain("20% completo");
    expect(briefing).toContain(
      "Foco imediato: Pergunte sobre Produto (o que a empresa vende e qual resultado concreto entrega ao cliente).",
    );
  });

  it("advances focus along Product -> ICP -> Persona -> Pains -> Out of target", () => {
    const profile = emptyCompanyProfile("Empresa Exemplo");
    profile.website = "https://exemplo.com.br";
    profile.sector = "Software B2B";
    profile.nodes.product = [
      { text: "Plataforma de gestão de contratos" },
      { text: "Automação de assinaturas corporativas" },
    ];

    expect(onboardingBriefing(profile)).toContain("Foco imediato: Pergunte sobre ICP");

    profile.nodes.icp = [
      { label: "Segmento", text: "escritórios e departamentos jurídicos" },
      { label: "Porte", text: "acima de 100 colaboradores" },
      { label: "Região", text: "Brasil" },
      { label: "Gatilho", text: "expansão de operações" },
    ];
    expect(onboardingBriefing(profile)).toContain("Foco imediato: Pergunte sobre Persona");

    profile.nodes.persona = [
      { label: "Cargo", text: "Diretor Jurídico" },
      { label: "Prioridade", text: "reduzir tempo de revisão contratual" },
    ];
    expect(onboardingBriefing(profile)).toContain("Foco imediato: Pergunte sobre Dores");

    profile.nodes.pains = [
      { text: "Contratos perdidos em planilhas" },
      { text: "Atraso no fechamento comercial por gargalo de minuta" },
    ];
    expect(onboardingBriefing(profile)).toContain("Foco imediato: Pergunte sobre Fora do alvo");
  });

  it("returns a short closing message when onboarding reaches 100%", () => {
    const profile = emptyCompanyProfile("Empresa Exemplo");
    profile.website = "https://exemplo.com.br";
    profile.sector = "Indústria de embalagens";
    profile.nodes.product = [
      { text: "Embalagem flexível sob medida" },
      { text: "Filme técnico de alta barreira" },
    ];
    profile.nodes.icp = [
      { label: "Segmento", text: "indústrias de alimentos" },
      { label: "Porte", text: "faturamento acima de R$ 20 mi" },
      { label: "Região", text: "Sul e Sudeste" },
      { label: "Gatilho", text: "abertura de nova linha" },
    ];
    profile.nodes.persona = [
      { label: "Cargo", text: "Gerente de Suprimentos" },
      { label: "Prioridade", text: "segurança de entrega" },
    ];
    profile.nodes.pains = [
      { text: "Atraso recorrente de fornecedor" },
      { text: "Perda de insumo por embalagem inadequada" },
    ];
    profile.nodes.out_of_target = [
      { text: "Empresas com menos de 10 funcionários" },
      { text: "Comércio varejista local" },
    ];

    const briefing = onboardingBriefing(profile);
    expect(briefing).toContain("100% concluído");
    expect(briefing).toContain("encerre a condução do onboarding");
    expect(briefing).not.toContain("Método de condução do onboarding");
  });
});
