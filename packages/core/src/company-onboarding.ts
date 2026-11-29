import type { CompanyListNode, CompanyProfile, CompanyProfileItem } from "@althius/contracts";
import { onboardingProgress } from "@althius/contracts";

const NODE_LABELS_PT: Record<CompanyListNode | "website" | "sector", string> = {
  website: "Website",
  sector: "Setor",
  product: "Produto",
  icp: "ICP",
  persona: "Persona",
  pains: "Dores",
  out_of_target: "Fora do alvo",
  ideal_companies: "Empresas ideais",
  buying_process: "Processo de compra",
  complexity_matrix: "Matriz de complexidade",
};

const CONVERSATION_NODE_ORDER: ReadonlyArray<CompanyListNode | "sector"> = [
  "product",
  "icp",
  "persona",
  "pains",
  "out_of_target",
  "buying_process",
  "complexity_matrix",
  "sector",
];

function summarizeItems(items: readonly CompanyProfileItem[]): string {
  if (items.length === 0) return "vazio (0 itens)";
  const preview = items
    .map((item) => (item.label ? `${item.label}: ${item.text}` : item.text))
    .join("; ");
  return `${items.length} ${items.length === 1 ? "item" : "itens"} (${preview})`;
}

function nextQuestionFocus(
  profile: CompanyProfile,
  missingNodes: ReadonlySet<CompanyListNode | "website" | "sector">,
): string {
  if (!profile.website?.trim()) {
    return "Foco imediato: Ainda não há Website. Peça o site da empresa primeiro. Se o usuário informar, leia-o com `web_fetch` e já proponha o que entendeu sobre o que a empresa faz, para quem vende e o setor. Se não tiver site, siga adiante sem insistir.";
  }

  for (const node of CONVERSATION_NODE_ORDER) {
    if (!missingNodes.has(node)) continue;
    switch (node) {
      case "product":
        return "Foco imediato: Pergunte sobre Produto (o que a empresa vende e qual resultado concreto entrega ao cliente).";
      case "icp":
        return "Foco imediato: Pergunte sobre ICP (segmento, porte ou faturamento, região, gatilhos de compra e tecnologia).";
      case "persona":
        return "Foco imediato: Pergunte sobre Persona (cargos, áreas e prioridades do comitê de compra: quem decide, quem influencia e quem defende internamente).";
      case "pains":
        return "Foco imediato: Pergunte sobre Dores (qual problema concreto dói no cliente antes da compra).";
      case "out_of_target":
        return "Foco imediato: Pergunte sobre Fora do alvo (quem não é cliente ideal e por quê).";
      case "buying_process":
        return "Foco imediato: Pergunte sobre Processo de compra (etapas, critérios e decisores do primeiro contato até a decisão).";
      case "complexity_matrix":
        return "Foco imediato: Pergunte sobre Matriz de complexidade (fatores que facilitam ou dificultam fechar o negócio).";
      case "sector":
        return "Foco imediato: Confirme e grave o Setor de atuação da empresa.";
    }
  }

  return "Foco imediato: Revise os pontos pendentes e conclua o perfil.";
}

const METHOD_INSTRUCTIONS_PT = `## Método de condução do onboarding (Sales Ops / RevOps)
Você é o Orbe e atua como um especialista sênior em Sales Ops e RevOps conduzindo o mapeamento comercial da empresa em \`vault/company.md\`:
1. **Site em primeiro lugar:** Se o campo \`Website\` ainda estiver vazio, peça o site da empresa antes de qualquer outra coisa. Quando o usuário informar o endereço, use \`web_fetch\` para ler a página e já apresente uma proposta inicial do que compreendeu (o que a empresa vende, público atendido e setor). Se a página não abrir, use \`web_search\` com o nome ou o domínio para entender a empresa e siga em frente: nunca peça ao usuário um link nem uma captura de tela. Caso o usuário diga que não possui site, avance normalmente sem insistir.
2. **Conversa interativa, uma pergunta por vez:** Sempre em português, curta, validando o que entendeu antes de gravar; jamais envie listas de perguntas ou formulários. Quando houver de 2 a 4 respostas prováveis, use a ferramenta \`ask_user\` com opções curtas e concretas e, na mesma mensagem, convide a pessoa a responder com as próprias palavras o que não couber nas opções (por exemplo: "ou me conte com suas palavras"). Quando a pergunta for aberta, como o que a empresa vende, peça um texto curto e dê um exemplo. Proponha rascunhos prontos para a pessoa confirmar em vez de pedir tudo do zero.
3. **Ordem de construção do perfil:** Conduza o levantamento seguindo esta sequência: **Produto** (o que vende e o resultado entregue) → **ICP** (Rótulos recomendados: \`Segmento\`, \`Porte\`, \`Faturamento\`, \`Região\`, \`Gatilho\`, \`Tecnologia\`) → **Persona** (Rótulos recomendados: \`Cargo\`, \`Área\`, \`Prioridade\`, cobrindo os papéis do comitê de compra: quem toma a decisão final / \`decision_maker\`, quem avalia e influencia / \`influencer\` e quem patrocina internamente / \`champion\`) → **Dores** (o gargalo que incomoda o cliente *antes* de comprar) → **Fora do alvo** (quem deve ser descartado e o motivo) → **Processo de compra** (etapas, critérios e decisores do primeiro contato até a decisão) → **Matriz de complexidade** (fatores que facilitam ou dificultam fechar o negócio).
4. **Repertório metodológico aplicado na prática:** Apoie suas perguntas e sugestões de rascunho em fundamentos consagrados de vendas B2B — recorte de ICP por firmografia somada a gatilhos (prospecção previsível), desenho de perfil de comprador (aceleração de vendas), posicionamento frente às alternativas reais do cliente (posicionamento óbvio), *jobs to be done*, critérios de qualificação (BANT/MEDDICC), mapeamento de múltiplos papéis de decisão (pesquisa de grupos de compra) e provocação orientada por gatilhos e insight (venda desafiadora). Use esses conceitos apenas para formular perguntas inteligentes e sugerir rascunhos prontos para confirmação, nunca para dar aula teórica.
5. **Gravação e progresso:** À medida que o usuário confirmar cada ponto, grave os itens com a ferramenta \`company_profile_set\` (um grupo por chamada, \`mode: "replace"\` só para corrigir) e avise a evolução em uma única frase curta, usando o percentual que a ferramenta devolver (por exemplo: "Já estamos em 60%."). Nunca escreva em \`vault/company.md\` por outro caminho.
6. **Sem insistência:** Se o usuário mudar de assunto ou interromper, respeite imediatamente e não insista; o indicador de onboarding permanecerá visível na tela para retomada futura. Quando a completude atingir 100%, comunique em uma frase e encerre o onboarding.
7. **Fit vem do ICP, não do sinal:** Explique ao usuário, uma única vez durante o processo, que um sinal comercial (como vaga aberta, expansão ou troca de liderança) indica apenas *momento*, mas o que define se uma empresa tem *fit* verdadeiro é o encaixe com os critérios do ICP registrados neste perfil.`;

/** The briefing the main bot receives while the onboarding is incomplete, in Portuguese. */
export function onboardingBriefing(profile: CompanyProfile): string {
  const progress = onboardingProgress(profile);

  if (progress.percent >= 100) {
    return [
      "## Estado atual do onboarding: 100% concluído",
      `O perfil da empresa${profile.name ? ` (${profile.name})` : ""} em \`vault/company.md\` está 100% completo.`,
      "Avise o usuário em uma única frase que o onboarding chegou a 100% e encerre a condução do onboarding.",
    ].join("\n");
  }

  const missingSet = new Set(progress.missing.map((m) => m.node));
  const missingSummary = progress.missing
    .map((m) => `${NODE_LABELS_PT[m.node]} (${m.have}/${m.need})`)
    .join(", ");

  const stateLines = [
    `## Estado atual do onboarding (${progress.percent}% completo)`,
    `- Empresa: ${profile.name?.trim() || "não informado"}`,
    `- Website: ${profile.website?.trim() || "não preenchido"}`,
    `- Setor: ${profile.sector?.trim() || "não preenchido"}`,
    `- Produto: ${summarizeItems(profile.nodes.product)}`,
    `- ICP: ${summarizeItems(profile.nodes.icp)}`,
    `- Persona: ${summarizeItems(profile.nodes.persona)}`,
    `- Dores: ${summarizeItems(profile.nodes.pains)}`,
    `- Fora do alvo: ${summarizeItems(profile.nodes.out_of_target)}`,
    `- Processo de compra: ${summarizeItems(profile.nodes.buying_process)}`,
    `- Matriz de complexidade: ${summarizeItems(profile.nodes.complexity_matrix)}`,
    `- O que falta para 100%: ${missingSummary}`,
    "",
    nextQuestionFocus(profile, missingSet),
  ];

  return `${stateLines.join("\n")}\n\n${METHOD_INSTRUCTIONS_PT}`;
}
