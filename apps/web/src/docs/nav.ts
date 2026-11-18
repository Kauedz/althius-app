/** A language the guide is written in. Any other UI language reads the English guide, then falls back to Portuguese. */
export type DocsLanguage = "pt" | "en";

type Titled = { pt: string; en: string };

export type DocPage = {
  /** Last part of the URL, and the name of the Markdown file inside its section folder. */
  slug: string;
  title: Titled;
  /** One line shown on the home page and in search results. */
  summary: Titled;
};

export type DocSection = {
  slug: string;
  title: Titled;
  summary: Titled;
  pages: readonly DocPage[];
};

/** The help center, in reading order: what a person needs first comes first. */
export const DOC_SECTIONS: readonly DocSection[] = [
  {
    slug: "comecando",
    title: { pt: "Começando", en: "Getting started" },
    summary: {
      pt: "O que é o Althius, como entrar e os conceitos que aparecem em todo lugar.",
      en: "What Althius is, how to start and the ideas you will meet everywhere.",
    },
    pages: [
      {
        slug: "visao-geral",
        title: { pt: "Visão geral", en: "Overview" },
        summary: {
          pt: "Como o Althius funciona, do primeiro bot à sequência aprovada.",
          en: "How Althius works, from your first bot to an approved sequence.",
        },
      },
      {
        slug: "primeiros-passos",
        title: { pt: "Primeiros passos", en: "First steps" },
        summary: {
          pt: "Criar a conta, conectar um modelo e conversar com o Orbe.",
          en: "Create your account, connect a model and talk to Orb.",
        },
      },
      {
        slug: "conceitos",
        title: { pt: "Conceitos básicos", en: "Key concepts" },
        summary: {
          pt: "Espaço, bot, conta, sinal, sequência, aprovação e crédito em poucas linhas.",
          en: "Space, bot, account, signal, sequence, approval and credit in a few lines.",
        },
      },
    ],
  },
  {
    slug: "conversar",
    title: { pt: "Conversar com os bots", en: "Chatting with bots" },
    summary: {
      pt: "Bots, grupos, mensagens, voz, memória e rotinas.",
      en: "Bots, groups, messages, voice, memory and routines.",
    },
    pages: [
      {
        slug: "bots",
        title: { pt: "Bots e conversas", en: "Bots and chats" },
        summary: {
          pt: "A barra lateral, criar e organizar bots, perfil e avatar.",
          en: "The sidebar, creating and organizing bots, profile and avatar.",
        },
      },
      {
        slug: "mensagem",
        title: { pt: "O campo de mensagem", en: "The message box" },
        summary: {
          pt: "Anexos, menções com @, habilidades com /, ditado e respostas.",
          en: "Attachments, @ mentions, / skills, dictation and replies.",
        },
      },
      {
        slug: "grupos",
        title: { pt: "Grupos com pessoas e bots", en: "Groups with people and bots" },
        summary: {
          pt: "Conversar com a equipe e vários bots no mesmo lugar.",
          en: "Talk to your team and several bots in one place.",
        },
      },
      {
        slug: "voz",
        title: { pt: "Voz, ditado e chamadas", en: "Voice, dictation and calls" },
        summary: {
          pt: "Falar com os bots, ouvir as respostas e atender ligações.",
          en: "Speak to bots, hear replies and take calls.",
        },
      },
      {
        slug: "modelos",
        title: { pt: "Modelos e respostas rápidas", en: "Models and fast replies" },
        summary: {
          pt: "Escolher o modelo de IA, o esforço de raciocínio e os modelos de apoio.",
          en: "Choose the AI model, reasoning effort and the helper models.",
        },
      },
      {
        slug: "memoria",
        title: { pt: "Memória, cofre e habilidades", en: "Memory, vault and skills" },
        summary: {
          pt: "O que os bots lembram, o que fica sempre à vista e as receitas prontas.",
          en: "What bots remember, what is always in view and ready-made recipes.",
        },
      },
      {
        slug: "rotinas",
        title: { pt: "Rotinas", en: "Routines" },
        summary: {
          pt: "Tarefas que o bot faz sozinho, no horário ou quando algo acontece.",
          en: "Tasks a bot does by itself, on a schedule or when something happens.",
        },
      },
      {
        slug: "arquivos",
        title: { pt: "Arquivos, busca e atividade", en: "Files, search and activity" },
        summary: {
          pt: "Achar o que os bots geraram e acompanhar o que está rodando.",
          en: "Find what bots produced and follow what is running.",
        },
      },
    ],
  },
  {
    slug: "prospeccao",
    title: { pt: "Prospecção", en: "Prospecting" },
    summary: {
      pt: "Contas, contatos, descoberta, sinais, sequências e aprovações.",
      en: "Accounts, contacts, discovery, signals, sequences and approvals.",
    },
    pages: [
      {
        slug: "contas",
        title: { pt: "Contas e Contatos", en: "Accounts and Contacts" },
        summary: {
          pt: "Tabela, Kanban, filtros, importação e exportação.",
          en: "Table, Kanban, filters, import and export.",
        },
      },
      {
        slug: "conta",
        title: { pt: "A página da conta", en: "The account page" },
        summary: {
          pt: "Sinais, comitê, interações, observações, Receita e CRM de uma empresa.",
          en: "Signals, committee, interactions, notes, registry data and CRM for one company.",
        },
      },
      {
        slug: "descoberta",
        title: { pt: "Descoberta de empresas", en: "Company discovery" },
        summary: {
          pt: "Achar empresas por atividade, local e porte, e salvar buscas.",
          en: "Find companies by activity, place and size, and save searches.",
        },
      },
      {
        slug: "comite",
        title: { pt: "Comitê de compra e enriquecimento", en: "Buying committee and enrichment" },
        summary: {
          pt: "Achar decisores, e-mails e telefones e saber de onde vem cada dado.",
          en: "Find decision makers, emails and phones and see where each fact comes from.",
        },
      },
      {
        slug: "sinais",
        title: { pt: "Sinais", en: "Signals" },
        summary: {
          pt: "Vigiar sinais de compra, usar o catálogo e fazer testes de atendimento.",
          en: "Watch buying signals, use the catalog and run service tests.",
        },
      },
      {
        slug: "sequencias",
        title: { pt: "Sequências", en: "Sequences" },
        summary: {
          pt: "Cadências por e-mail, LinkedIn e WhatsApp com aprovação única.",
          en: "E-mail, LinkedIn and WhatsApp cadences with one approval.",
        },
      },
      {
        slug: "aprovacoes",
        title: { pt: "Aprovações", en: "Approvals" },
        summary: {
          pt: "A fila do que espera por você e as regras do que o bot pode fazer sozinho.",
          en: "What is waiting for you and the rules for what a bot may do alone.",
        },
      },
      {
        slug: "marketing",
        title: { pt: "Marketing enxuto", en: "Lean marketing" },
        summary: {
          pt: "Calendário editorial aprovado, campanhas somente-leitura e engajamento B2B no Instagram.",
          en: "Approved post calendar, read-only ad campaigns and B2B Instagram engagement.",
        },
      },
    ],
  },
  {
    slug: "conexoes",
    title: { pt: "Conexões", en: "Connections" },
    summary: {
      pt: "Aplicativos, MCP, mensageiros, remetentes, assistentes e o computador do bot.",
      en: "Apps, MCP, messengers, senders, assistants and the bot's computer.",
    },
    pages: [
      {
        slug: "aplicativos",
        title: { pt: "Aplicativos", en: "Apps" },
        summary: {
          pt: "Conectar CRM, e-mail, agenda e outros apps aos bots.",
          en: "Connect CRM, e-mail, calendar and other apps to your bots.",
        },
      },
      {
        slug: "mcp",
        title: { pt: "Servidores MCP", en: "MCP servers" },
        summary: {
          pt: "Adicionar ferramentas extras por um servidor MCP.",
          en: "Add extra tools through an MCP server.",
        },
      },
      {
        slug: "mensageiros",
        title: { pt: "Mensageiros", en: "Messengers" },
        summary: {
          pt: "Conversar com os bots pelo Telegram, WhatsApp e Slack.",
          en: "Talk to your bots on Telegram, WhatsApp and Slack.",
        },
      },
      {
        slug: "remetentes",
        title: { pt: "Contas remetentes e CRM", en: "Sender accounts and CRM" },
        summary: {
          pt: "De onde saem os e-mails e mensagens, e como enviar ao CRM.",
          en: "Where e-mails and messages are sent from, and how to send to your CRM.",
        },
      },
      {
        slug: "assistentes",
        title: { pt: "Assistentes externos", en: "External assistants" },
        summary: {
          pt: "Deixar o Claude ou o ChatGPT ler suas contas e anotações.",
          en: "Let Claude or ChatGPT read your accounts and notes.",
        },
      },
      {
        slug: "computador",
        title: { pt: "O computador do bot", en: "The bot's computer" },
        summary: {
          pt: "Navegador, terminal e arquivos: ver, assumir o controle e ensinar tarefas.",
          en: "Browser, terminal and files: watch, take control and teach tasks.",
        },
      },
    ],
  },
  {
    slug: "equipe",
    title: { pt: "Equipe e conta", en: "Team and account" },
    summary: {
      pt: "Espaços, créditos, segurança e as configurações.",
      en: "Spaces, credits, security and settings.",
    },
    pages: [
      {
        slug: "espacos",
        title: { pt: "Espaços, membros e convites", en: "Spaces, members and invitations" },
        summary: {
          pt: "Quem vê o quê, papéis e como convidar a equipe.",
          en: "Who sees what, roles and how to invite your team.",
        },
      },
      {
        slug: "creditos",
        title: { pt: "Créditos, uso e cobrança", en: "Credits, usage and billing" },
        summary: {
          pt: "O que consome créditos, os limites do mês e a assinatura.",
          en: "What uses credits, monthly limits and the subscription.",
        },
      },
      {
        slug: "seguranca",
        title: { pt: "Segurança da conta", en: "Account security" },
        summary: {
          pt: "Senha, chave de acesso, exportar dados e excluir a conta.",
          en: "Password, passkey, exporting data and deleting the account.",
        },
      },
      {
        slug: "configuracoes",
        title: { pt: "Guia das Configurações", en: "Settings guide" },
        summary: {
          pt: "Cada seção das Configurações e o que ela muda.",
          en: "Every Settings section and what it changes.",
        },
      },
      {
        slug: "operador",
        title: { pt: "Painel do operador", en: "Operator panel" },
        summary: {
          pt: "Para quem administra o servidor: empresas, acesso, créditos e fontes de dados.",
          en: "For whoever runs the server: companies, access, credits and data sources.",
        },
      },
    ],
  },
  {
    slug: "ajuda",
    title: { pt: "Ajuda", en: "Help" },
    summary: {
      pt: "Atalhos, problemas comuns, perguntas frequentes e privacidade.",
      en: "Shortcuts, common problems, FAQ and privacy.",
    },
    pages: [
      {
        slug: "atalhos",
        title: { pt: "Atalhos e dicas", en: "Shortcuts and tips" },
        summary: {
          pt: "Fazer mais rápido, com o teclado e com a barra lateral.",
          en: "Work faster with the keyboard and the sidebar.",
        },
      },
      {
        slug: "problemas",
        title: { pt: "Problemas comuns", en: "Common problems" },
        summary: {
          pt: "O bot não responde, créditos acabaram, computador parado e outros avisos.",
          en: "The bot does not answer, credits ran out, the computer stopped and other messages.",
        },
      },
      {
        slug: "faq",
        title: { pt: "Perguntas frequentes", en: "Frequently asked questions" },
        summary: {
          pt: "Respostas curtas para as dúvidas mais comuns.",
          en: "Short answers to the most common questions.",
        },
      },
      {
        slug: "privacidade",
        title: { pt: "Privacidade e seus dados", en: "Privacy and your data" },
        summary: {
          pt: "Quem vê o quê, onde os dados ficam e a LGPD.",
          en: "Who sees what, where data lives and data-protection duties.",
        },
      },
    ],
  },
];

export const DOCS_HOME = "/docs";

export function docPath(section: string, page: string): string {
  return `${DOCS_HOME}/${section}/${page}`;
}

/** The guide's language for a UI language: Portuguese for any Portuguese locale, English otherwise. */
export function docsLanguageFor(locale: string): DocsLanguage {
  return locale.toLowerCase().startsWith("pt") ? "pt" : "en";
}

export type DocEntry = { section: DocSection; page: DocPage };

/** Every page in reading order, for previous and next links and for the search index. */
export function allDocEntries(): DocEntry[] {
  return DOC_SECTIONS.flatMap((section) => section.pages.map((page) => ({ section, page })));
}

export function findDocEntry(sectionSlug: string, pageSlug: string): DocEntry | undefined {
  const section = DOC_SECTIONS.find((candidate) => candidate.slug === sectionSlug);
  const page = section?.pages.find((candidate) => candidate.slug === pageSlug);
  return section && page ? { section, page } : undefined;
}
