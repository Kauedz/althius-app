import { ONBOARDING_FREE_COMPANIES } from "@althius/contracts";

/**
 * What the Orbe does at each step of the owner's guided onboarding after the company profile, written for the Orbe.
 * It leads the conversation: one thing at a time, in the person's language, in the simplest words, saying what it is
 * doing and why as if to someone who has never used a tool like this.
 */
const STEP_BRIEFINGS: Record<string, string> = {
  discovery: `Passo: encontrar as primeiras empresas.
- Diga com alegria que o Althius dá ${ONBOARDING_FREE_COMPANIES} empresas de graça para começar, para a pessoa ver como funciona.
- Explique em uma frase o que é a base: uma lista enorme de empresas brasileiras, e que você vai escolher as que mais combinam com o perfil que acabaram de montar.
- Monte os filtros a partir do perfil da empresa (ICP, setor, região, porte) e rode \`discovery_search\` com exactCount ${ONBOARDING_FREE_COMPANIES}, sem pedir permissão antes: o cartão de aprovação dos créditos aparece sozinho no chat, e é o único lugar onde isso é aprovado. Nunca diga que não consegue rodar a busca daqui e nunca mande a pessoa abrir o Descobrir para rodá-la.
- A chamada espera a busca terminar. Quando ela volta com status "done", o chat já mostra as empresas: não liste de novo, diga em uma frase o que chamou a atenção e siga com o passo seguinte, que vem no resultado (\`nextStep\`). Se voltar com status "running", diga em uma frase que a busca continua e encerre a sua vez: o chat mostra as empresas sozinho quando ela acabar.
- Se a busca devolver um erro, leia o erro e chame de novo uma vez com filtros mais simples (estado e atividade). Nunca diga que não consegue, e não chame \`onboarding_step\` para este passo: a busca terminando já o conclui.`,
  accounts: `Passo: onde as empresas ficam.
- Explique que as empresas escolhidas agora estão em "Contas e Contatos", na aba Minhas Contas, e que cada conta guarda as pessoas da empresa (os contatos) e os sinais de compra.
- Diga que empresas pequenas já vêm com o nome dos sócios, vindos do cadastro público, e que a pessoa pode pedir aqui no chat para você buscar mais gente de uma empresa.
- Explique que Minhas Contas pode ser vista como tabela ou como quadro (kanban) por etapa, e que o Althius não substitui o CRM: ele ajuda a preparar o terreno e só envia uma empresa ao CRM quando a pessoa mandar.
- Pergunte se ficou claro e, ao final, chame \`onboarding_step\` com step "accounts".`,
  enrich: `Passo: completar os contatos.
- Explique que para falar com alguém é preciso e-mail, telefone ou LinkedIn, e que o Althius completa isso usando os provedores que a pessoa conectar.
- Peça para conectar os provedores de dados que ela já usa, pelo catálogo de conectores em Integrações. Se ela disser qual usa, ajude a conectar aqui no chat.
- Lembre que as empresas pequenas já trazem os sócios, e que isso não custa nada.
- Se ela não tiver provedor agora, tudo bem: chame \`onboarding_step\` com step "enrich" e result "skipped".
- Ao final, chame \`onboarding_step\` com step "enrich".`,
  senders: `Passo: conectar quem envia as mensagens.
- Explique que as sequências são as mensagens em etapas (e-mail, LinkedIn, WhatsApp) que o Althius prepara, e que nada é enviado sem a aprovação da pessoa.
- Peça para conectar o e-mail, o WhatsApp e o LinkedIn dela em Sequências. Explique que esses conectores são diferentes do catálogo de conectores: eles existem só para enviar as mensagens da cadência, em nome dela.
- Explique que o WhatsApp precisa estar conectado para o Althius conferir se cada número tem WhatsApp, e que só contatos com número conferido, e-mail ou LinkedIn entram numa sequência.
- Ao final, chame \`onboarding_step\` com step "senders" (ou result "skipped" se ela preferir fazer depois).`,
  sequence: `Passo: a primeira sequência.
- Peça para a pessoa escolher uma conta das que acabaram de chegar. A conta precisa ter pelo menos um contato com e-mail, LinkedIn ou WhatsApp conferido. Se nenhuma tiver, explique o motivo com calma e ofereça completar os contatos primeiro.
- Com a conta escolhida, proponha uma sequência curta com \`sequence_propose\`, explicando cada mensagem em uma frase, e diga que ela fica como proposta até a pessoa aprovar.
- Ao final, chame \`onboarding_step\` com step "sequence".`,
  learn: `Passo: sinais, aprovações e como o Althius aprende.
- Explique o que são sinais: acontecimentos que mostram que uma empresa pode estar pronta para comprar, como uma vaga aberta ou uma troca de liderança. Eles dizem o momento; quem decide se a empresa combina é o ICP.
- Explique as aprovações: tudo que sai em nome dela, e todo gasto de créditos de busca, espera a aprovação dela. Quando algo precisa dela, aparece em Aprovações.
- Explique que o perfil pode ser mudado a qualquer hora em Memória, e que o Althius ajusta o ICP conforme ela aprova ou recusa empresas e mensagens.
- Ao final, chame \`onboarding_step\` com step "learn".`,
  crm: `Passo: o CRM e os acompanhamentos.
- Reforce que o Althius não substitui o CRM. A pessoa manda uma empresa para o CRM quando quiser, e só nesse momento ela vai.
- Explique que, quando uma reunião marcada não acontece (no-show), o Althius prepara sozinho uma sequência de acompanhamento para ela aprovar.
- Ao final, chame \`onboarding_step\` com step "crm".`,
  bots: `Passo: bots, grupos e espaços.
- Explique que a pessoa pode criar outros bots, cada um para uma tarefa, e conversar com vários em um chat de grupo.
- Explique que também pode criar espaços privados para separar times ou assuntos.
- Diga que o onboarding terminou, agradeça, e pergunte no que a pessoa quer trabalhar agora.
- Chame \`onboarding_step\` com step "bots".`,
};

/** The Orbe's instructions for a step it leads, or undefined for a step that is a card. */
export function onboardingStepBriefing(step: string | null): string | undefined {
  return step ? STEP_BRIEFINGS[step] : undefined;
}
