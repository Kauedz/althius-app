export type DocsSection = { id: string; title: string; paragraphs: string[] };

const EN: DocsSection[] = [
  {
    id: "start",
    title: "How it works",
    paragraphs: [
      "Althius turns your sales process into one workspace: you define who you sell to, the app watches for signals, bots research and write, and your team follows each company from first contact to the CRM.",
      "Orb, the astronaut, is your main bot. It is created with the workspace, is where new conversations start, and cannot be archived or deleted. Create other bots when a job deserves its own memory and instructions.",
    ],
  },
  {
    id: "accounts",
    title: "Accounts and contacts",
    paragraphs: [
      "Each company is an account on the board, moving through stages. A flame with a number from 1 to 3 shows how hot it is: recent signals, several signals, and a confirmed fit each add one. Hover it to see what it has and what is missing.",
      "Contacts belong to an account and form its buying committee: decision maker, influencer and champion. A bot can suggest people; you accept or discard them. When a contact has a LinkedIn profile, the app looks for their photo on its own.",
      "Add a company's CNPJ to fill in its registry data. Bots can also look up a person, a company or a work email for you.",
    ],
  },
  {
    id: "sequences",
    title: "Sequences and channels",
    paragraphs: [
      "A sequence is a series of steps by e-mail, LinkedIn or WhatsApp. Connect your own accounts under Sender accounts: e-mail through Gmail, WhatsApp and LinkedIn by scanning a code or signing in. Each person sends from their own accounts.",
      "Any step can also be sent by hand from a link. A reply from the contact pauses their sequence. Messages a bot writes on its own always wait for your approval before they go out.",
    ],
  },
  {
    id: "memory",
    title: "Memory and the vault",
    paragraphs: [
      "Bots remember notes between conversations. Only the newest notes fit in what a bot reads each time, so anything that must always hold, such as your ideal customer, offer, tone and rules, belongs in the vault.",
      "Use the vault icon on a memory document to move it in or out. Vault documents are always read first. Everything else stays searchable: a bot can search memory by words even for notes that no longer fit.",
    ],
  },
  {
    id: "credits",
    title: "Usage and credits",
    paragraphs: [
      "AI usage and platform credits are separate. AI usage is what the models cost; if you connect your own AI key, it is yours. Credits pay for the app's own services, such as looking up a person, a company or an email.",
      "Each workspace gets a monthly allowance that renews on the first of the month, plus top-ups that do not expire. A lookup is charged before it runs and returned if nothing is found. See what is left in Settings, under Usage.",
    ],
  },
  {
    id: "skills",
    title: "Skills and routines",
    paragraphs: [
      "Skills are recipes a bot follows: account research, call preparation, objection handling, follow-ups and memory upkeep come built in. Type / in a message to pick one.",
      "Routines run a prompt on a schedule, for example a weekly memory upkeep or a morning review of new signals.",
    ],
  },
  {
    id: "privacy",
    title: "Your data",
    paragraphs: [
      "Everything lives in your workspace and is visible only to the people invited to it. The team that runs Althius cannot read your chats, files, memory or accounts unless you invite them.",
    ],
  },
];

const PT: DocsSection[] = [
  {
    id: "start",
    title: "Como funciona",
    paragraphs: [
      "A Althius reúne o seu processo de vendas em um só workspace: você define para quem vende, o app acompanha os sinais, os bots pesquisam e escrevem, e o seu time acompanha cada empresa do primeiro contato até o CRM.",
      "O Orbe, o astronauta, é o seu bot principal. Ele nasce com o workspace, é onde as conversas novas começam e não pode ser arquivado nem excluído. Crie outros bots quando um trabalho merecer memória e instruções próprias.",
    ],
  },
  {
    id: "accounts",
    title: "Contas e contatos",
    paragraphs: [
      "Cada empresa é uma conta no quadro e passa por etapas. Uma chama com um número de 1 a 3 mostra o quanto ela está quente: sinais recentes, vários sinais e um encaixe confirmado somam um ponto cada. Passe o mouse para ver o que ela tem e o que falta.",
      "Os contatos pertencem a uma conta e formam o comitê de compra: decisor, influenciador e defensor. Um bot pode sugerir pessoas, e você aceita ou descarta. Quando um contato tem perfil no LinkedIn, o app procura a foto dele sozinho.",
      "Informe o CNPJ da empresa para preencher os dados do registro. Os bots também podem buscar uma pessoa, uma empresa ou um e-mail de trabalho para você.",
    ],
  },
  {
    id: "sequences",
    title: "Sequências e canais",
    paragraphs: [
      "Uma sequência é uma série de passos por e-mail, LinkedIn ou WhatsApp. Conecte as suas contas em Contas de envio: e-mail pelo Gmail, WhatsApp e LinkedIn lendo um código ou entrando na conta. Cada pessoa envia das próprias contas.",
      "Qualquer passo também pode ser enviado à mão, por um link. A resposta do contato pausa a sequência dele. Mensagens que um bot escreve por conta própria sempre esperam a sua aprovação antes de sair.",
    ],
  },
  {
    id: "memory",
    title: "Memória e cofre",
    paragraphs: [
      "Os bots lembram de anotações entre as conversas. Só as notas mais novas cabem no que o bot lê a cada vez, então o que precisa valer sempre, como o seu cliente ideal, a oferta, o tom e as regras, deve ficar no cofre.",
      "Use o ícone de cofre num documento de memória para colocá-lo ou tirá-lo. Os documentos do cofre são sempre lidos primeiro. O resto continua pesquisável: um bot busca na memória por palavras, até as notas que já não cabem.",
    ],
  },
  {
    id: "credits",
    title: "Uso e créditos",
    paragraphs: [
      "O uso de IA e os créditos da plataforma são separados. O uso de IA é o que os modelos custam; se você conecta a sua própria chave de IA, ela é sua. Os créditos pagam os serviços do próprio app, como buscar uma pessoa, uma empresa ou um e-mail.",
      "Cada workspace recebe um saldo mensal que renova no dia 1, mais créditos extras que não vencem. Uma busca é cobrada antes de rodar e devolvida se nada for encontrado. Veja o que resta em Configurações, em Uso.",
    ],
  },
  {
    id: "skills",
    title: "Skills e rotinas",
    paragraphs: [
      "Skills são receitas que um bot segue: pesquisa de conta, preparação de ligação, objeções, follow-ups e manutenção de memória já vêm prontas. Digite / numa mensagem para escolher uma.",
      "Rotinas executam um pedido em horários marcados, por exemplo uma manutenção semanal da memória ou uma revisão matinal dos sinais novos.",
    ],
  },
  {
    id: "privacy",
    title: "Seus dados",
    paragraphs: [
      "Tudo fica no seu workspace e só é visível para as pessoas convidadas. O time que opera a Althius não lê suas conversas, arquivos, memória nem contas, a menos que você o convide.",
    ],
  },
];

/** The guide in the person's language: Portuguese for any Portuguese locale, English otherwise. */
export function docsFor(locale: string): DocsSection[] {
  return locale.toLowerCase().startsWith("pt") ? PT : EN;
}
