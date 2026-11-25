import { describe, expect, it } from "vitest";
import {
  COMPANY_LIST_NODES,
  COMPANY_PROFILE_PATH,
  emptyCompanyProfile,
  onboardingProgress,
  parseCompanyProfile,
  writeCompanyProfile,
} from "./company-profile.js";

const EXAMPLE_MARKDOWN = `# Empresa Exemplo

Website: https://exemplo.com.br
Setor: Indústria de embalagens

## ICP
- Segmento: indústrias de alimentos e bebidas
- Porte: faturamento entre R$ 20 mi e R$ 200 mi
- Região: Sul e Sudeste
- Gatilho: abertura de nova planta ou linha de produção
- Tecnologia: usa ERP com módulo de compras

## Persona
- Cargo: diretor ou gerente de suprimentos
- Prioridade: reduzir custo de compra sem perder prazo

## Produto
- Embalagem flexível sob medida com prazo de 15 dias

## Dores
- Fornecedor atual atrasa entregas

## Fora do alvo
- Empresas com menos de 10 funcionários

## Processo de compra
- Etapa: diagnóstico com diretor de suprimentos
- Etapa: proposta técnica e análise de fornecedores

## Matriz de complexidade
- Fator: prazo de entrega inferior a 20 dias
- Fator: aprovação de qualidade em duas plantas
`;

describe("company-profile", () => {
  it("exports canonical path and list nodes", () => {
    expect(COMPANY_PROFILE_PATH).toBe("vault/company.md");
    expect(COMPANY_LIST_NODES).toEqual([
      "icp",
      "persona",
      "product",
      "pains",
      "out_of_target",
      "ideal_companies",
      "buying_process",
      "complexity_matrix",
    ]);
  });

  it("returns 0% progress for an empty document", () => {
    const profile = parseCompanyProfile("");
    expect(profile).toEqual(emptyCompanyProfile());
    const progress = onboardingProgress(profile);
    expect(progress.percent).toBe(0);
    expect(progress.missing).toEqual([
      { node: "website", have: 0, need: 1 },
      { node: "sector", have: 0, need: 1 },
      { node: "product", have: 0, need: 2 },
      { node: "icp", have: 0, need: 4 },
      { node: "persona", have: 0, need: 2 },
      { node: "pains", have: 0, need: 2 },
      { node: "out_of_target", have: 0, need: 2 },
    ]);
  });

  it("parses the example document and computes onboarding progress accurately", () => {
    const profile = parseCompanyProfile(EXAMPLE_MARKDOWN);
    expect(profile.name).toBe("Empresa Exemplo");
    expect(profile.website).toBe("https://exemplo.com.br");
    expect(profile.sector).toBe("Indústria de embalagens");
    expect(profile.nodes.icp).toEqual([
      { label: "Segmento", text: "indústrias de alimentos e bebidas" },
      { label: "Porte", text: "faturamento entre R$ 20 mi e R$ 200 mi" },
      { label: "Região", text: "Sul e Sudeste" },
      { label: "Gatilho", text: "abertura de nova planta ou linha de produção" },
      { label: "Tecnologia", text: "usa ERP com módulo de compras" },
    ]);
    expect(profile.nodes.persona).toEqual([
      { label: "Cargo", text: "diretor ou gerente de suprimentos" },
      { label: "Prioridade", text: "reduzir custo de compra sem perder prazo" },
    ]);
    expect(profile.nodes.product).toEqual([
      { text: "Embalagem flexível sob medida com prazo de 15 dias" },
    ]);
    expect(profile.nodes.pains).toEqual([{ text: "Fornecedor atual atrasa entregas" }]);
    expect(profile.nodes.out_of_target).toEqual([
      { text: "Empresas com menos de 10 funcionários" },
    ]);
    expect(profile.nodes.buying_process).toEqual([
      { label: "Etapa", text: "diagnóstico com diretor de suprimentos" },
      { label: "Etapa", text: "proposta técnica e análise de fornecedores" },
    ]);
    expect(profile.nodes.complexity_matrix).toEqual([
      { label: "Fator", text: "prazo de entrega inferior a 20 dias" },
      { label: "Fator", text: "aprovação de qualidade em duas plantas" },
    ]);

    // 10 (website) + 10 (sector) + 7.5 (product 1/2) + 25 (icp 5/4) + 15 (persona 2/2) + 7.5 (pains 1/2) + 5 (out_of_target 1/2) = 80
    const progress = onboardingProgress(profile);
    expect(progress.percent).toBe(80);
    expect(progress.missing).toEqual([
      { node: "product", have: 1, need: 2 },
      { node: "pains", have: 1, need: 2 },
      { node: "out_of_target", have: 1, need: 2 },
    ]);
  });

  it("reaches 100% when all nodes meet their minimum counts", () => {
    const profile = parseCompanyProfile(EXAMPLE_MARKDOWN);
    profile.nodes.product.push({ text: "Consultoria técnica de envase" });
    profile.nodes.pains.push({ text: "Perda de matéria-prima no transporte" });
    profile.nodes.out_of_target.push({ text: "Varejo final sem operação fabril" });

    const progress = onboardingProgress(profile);
    expect(progress.percent).toBe(100);
    expect(progress.missing).toEqual([]);
  });

  it("satisfies parse(write(x)) === x roundtrip", () => {
    const profile = parseCompanyProfile(EXAMPLE_MARKDOWN);
    const written = writeCompanyProfile("", profile);
    expect(parseCompanyProfile(written)).toEqual(profile);
  });

  it("returns the exact same markdown when writing without changes", () => {
    expect(writeCompanyProfile(EXAMPLE_MARKDOWN, parseCompanyProfile(EXAMPLE_MARKDOWN))).toBe(
      EXAMPLE_MARKDOWN,
    );
  });

  it("preserves unknown sections and extra blank lines when updating a profile", () => {
    const withUnknownAndBlanks = `# Empresa Exemplo


Website: https://exemplo.com.br
Setor: Indústria de embalagens

## ICP
- Segmento: indústrias de alimentos e bebidas


## Notas Internas
Texto livre do usuário que não deve ser perdido.
- Item de nota interna


## Produto
- Embalagem flexível sob medida com prazo de 15 dias
`;

    const parsed = parseCompanyProfile(withUnknownAndBlanks);
    // Sem mudança devolve texto idêntico
    expect(writeCompanyProfile(withUnknownAndBlanks, parsed)).toBe(withUnknownAndBlanks);

    // Alterando Produto: Notas Internas e linhas em branco extras em ICP sobrevivem
    const updated = {
      ...parsed,
      nodes: {
        ...parsed.nodes,
        product: [
          ...parsed.nodes.product,
          { label: "Prazo", text: "entrega garantida em 15 dias" },
        ],
      },
    };
    const rewritten = writeCompanyProfile(withUnknownAndBlanks, updated);
    expect(rewritten).toContain(
      "## Notas Internas\nTexto livre do usuário que não deve ser perdido.\n- Item de nota interna",
    );
    expect(rewritten).toContain("# Empresa Exemplo\n\n\nWebsite:");
    expect(rewritten).toContain(
      "- Segmento: indústrias de alimentos e bebidas\n\n\n## Notas Internas",
    );
    expect(parseCompanyProfile(rewritten)).toEqual(updated);
  });

  it("treats labels longer than 30 characters as plain text", () => {
    const longLabel = "Rótulo com mais de trinta caracteres aqui";
    expect(longLabel.length).toBeGreaterThan(30);
    const md = `## ICP\n- ${longLabel}: detalhe importante\n- Rótulo curto: valor normal\n`;
    const parsed = parseCompanyProfile(md);
    expect(parsed.nodes.icp).toEqual([
      { text: `${longLabel}: detalhe importante` },
      { label: "Rótulo curto", text: "valor normal" },
    ]);
  });

  it("ignores empty bullet items", () => {
    const md = `## Dores\n-\n-   \n- Atraso recorrente na linha\n- \t \n`;
    const parsed = parseCompanyProfile(md);
    expect(parsed.nodes.pains).toEqual([{ text: "Atraso recorrente na linha" }]);
  });

  it("accepts and preserves CRLF line endings", () => {
    const crlfDoc = EXAMPLE_MARKDOWN.replace(/\n/g, "\r\n");
    const parsed = parseCompanyProfile(crlfDoc);
    expect(parsed).toEqual(parseCompanyProfile(EXAMPLE_MARKDOWN));
    expect(writeCompanyProfile(crlfDoc, parsed)).toBe(crlfDoc);

    const modified = {
      ...parsed,
      sector: "Logística industrial",
    };
    const rewritten = writeCompanyProfile(crlfDoc, modified);
    expect(rewritten).toContain("\r\n");
    expect(rewritten).not.toMatch(/[^\r]\n/);
    expect(parseCompanyProfile(rewritten)).toEqual(modified);
  });
});
