import type { SignalFamily, SignalNiche, SignalType } from './types'

export const SIGNAL_FAMILIES: SignalFamily[] = [
  {
    "id": "vagas-e-equipes",
    "name": "Vagas e equipes",
    "group": "externo"
  },
  {
    "id": "movimentacao-profissional",
    "name": "Movimentação profissional",
    "group": "externo"
  },
  {
    "id": "capital-e-financas",
    "name": "Capital e finanças",
    "group": "externo"
  },
  {
    "id": "expansao-e-registros",
    "name": "Expansão e registros",
    "group": "externo"
  },
  {
    "id": "tecnologia",
    "name": "Tecnologia",
    "group": "externo"
  },
  {
    "id": "noticias-e-iniciativas",
    "name": "Notícias e iniciativas",
    "group": "externo"
  },
  {
    "id": "eventos-e-conteudo",
    "name": "Eventos e conteúdo",
    "group": "externo"
  },
  {
    "id": "anuncios",
    "name": "Anúncios",
    "group": "externo"
  },
  {
    "id": "presenca-publica",
    "name": "Presença pública",
    "group": "externo"
  },
  {
    "id": "comercio-exterior",
    "name": "Comércio exterior",
    "group": "externo"
  },
  {
    "id": "regulacao",
    "name": "Regulação e processos",
    "group": "externo"
  },
  {
    "id": "energia",
    "name": "Energia",
    "group": "externo"
  },
  {
    "id": "agro",
    "name": "Agro",
    "group": "externo"
  },
  {
    "id": "reputacao-e-concorrencia",
    "name": "Reputação e concorrência",
    "group": "externo"
  },
  {
    "id": "comunidades-e-intencao",
    "name": "Comunidades e intenção",
    "group": "externo"
  },
  {
    "id": "comportamento-no-site",
    "name": "Comportamento no site",
    "group": "interno"
  },
  {
    "id": "historico-comercial",
    "name": "Histórico comercial",
    "group": "interno"
  },
  {
    "id": "testes-e-verificacoes",
    "name": "Testes e verificações",
    "group": "originado"
  }
]

export const SIGNAL_NICHES: SignalNiche[] = [
  {
    "id": "comex-e-importacao",
    "name": "Comex e importação",
    "suggestedRoles": [
      "Analista de comércio exterior",
      "Coordenador de importação",
      "Especialista em drawback",
      "Despachante aduaneiro"
    ]
  },
  {
    "id": "contabilidade-e-tributario",
    "name": "Contabilidade e tributário",
    "suggestedRoles": [
      "Analista fiscal",
      "Coordenador tributário",
      "Contador",
      "Analista de obrigações acessórias"
    ]
  },
  {
    "id": "juridico-empresarial",
    "name": "Jurídico empresarial",
    "suggestedRoles": [
      "Advogado empresarial",
      "Analista jurídico",
      "Coordenador de contratos",
      "Compliance"
    ]
  },
  {
    "id": "energia-e-mercado-livre",
    "name": "Energia e mercado livre",
    "suggestedRoles": [
      "Analista de energia",
      "Gestor de mercado livre",
      "Engenheiro eletricista",
      "Comprador de energia"
    ]
  },
  {
    "id": "industria-fornecedores-b2b",
    "name": "Indústria, fornecedores B2B",
    "suggestedRoles": [
      "Engenheiro de manutenção",
      "Comprador industrial",
      "Coordenador de produção",
      "Engenheiro de processos"
    ]
  },
  {
    "id": "logistica-e-transporte",
    "name": "Logística e transporte",
    "suggestedRoles": [
      "Analista de logística",
      "Coordenador de transporte",
      "Gerente de centro de distribuição",
      "Planejador de rotas"
    ]
  },
  {
    "id": "corretoras-de-beneficios",
    "name": "Corretoras de benefícios",
    "suggestedRoles": [
      "Consultor de benefícios",
      "Analista de recursos humanos",
      "Coordenador de gente e gestão",
      "Gerente de benefícios"
    ]
  },
  {
    "id": "agro-b2b",
    "name": "Agro B2B",
    "suggestedRoles": [
      "Agrônomo",
      "Gerente comercial agro",
      "Analista de crédito rural",
      "Coordenador de compras agrícolas"
    ]
  }
]

export const SIGNAL_TYPES: SignalType[] = [
  {
    "id": "abertura-de-vagas",
    "familyId": "vagas-e-equipes",
    "name": "Abertura de vagas",
    "description": "Acompanha vagas publicadas para os cargos do nicho, num card só.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "vagas-no-indeed",
    "familyId": "vagas-e-equipes",
    "name": "Vagas no Indeed",
    "description": "Acompanha as vagas que a empresa publica no Indeed; a vaga que também está no LinkedIn conta uma vez.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "primeira-contratacao",
    "familyId": "vagas-e-equipes",
    "name": "Primeira contratação de uma função",
    "description": "Avisa quando a empresa abre a primeira vaga de uma função que ainda não tinha, como a primeira pessoa de dados.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "contratacao-gtm-revops",
    "familyId": "vagas-e-equipes",
    "name": "Contratações de GTM e RevOps",
    "description": "Encontra a primeira liderança de RevOps ou operações de vendas, o momento em que o time começa a sistematizar.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "crescimento-de-equipes",
    "familyId": "vagas-e-equipes",
    "name": "Crescimento ou redução de equipes",
    "description": "Aponta quando o quadro da empresa cresce ou encolhe além do ritmo do nicho.",
    "nicheIds": [
      "corretoras-de-beneficios",
      "contabilidade-e-tributario",
      "logistica-e-transporte",
      "industria-fornecedores-b2b"
    ]
  },
  {
    "id": "dores-em-vagas",
    "familyId": "vagas-e-equipes",
    "name": "Dores e projetos descritos em vagas",
    "description": "Lê como a empresa descreve o problema nas vagas e relaciona o texto às dores que você resolve.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "nova-lideranca",
    "familyId": "movimentacao-profissional",
    "name": "Nova liderança",
    "description": "Detecta a chegada de uma nova liderança nas áreas que decidem a compra.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "novas-contratacoes",
    "familyId": "movimentacao-profissional",
    "name": "Novas contratações e saídas",
    "description": "Registra quem entrou ou saiu nos cargos do comitê de compra.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "promocoes",
    "familyId": "movimentacao-profissional",
    "name": "Promoções e mudança de emprego",
    "description": "Avisa quando alguém é promovido ou muda de empresa e passa a decidir a compra.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "anuncio-de-movimentacao",
    "familyId": "movimentacao-profissional",
    "name": "Anúncio público de movimentação",
    "description": "Lê publicações em que alguém da empresa anuncia um cargo novo, uma promoção ou uma chegada.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "antigos-compradores",
    "familyId": "movimentacao-profissional",
    "name": "Antigos compradores em nova empresa",
    "description": "Segue compradores e campeões antigos até o próximo emprego e avisa quando chegam a uma empresa do seu ICP.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "rodadas",
    "familyId": "capital-e-financas",
    "name": "Rodadas de investimento",
    "description": "Capta rodadas anunciadas e discretas e confere o plano de contratação que vem depois.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "fusoes-aquisicoes",
    "familyId": "capital-e-financas",
    "name": "Fusões e aquisições",
    "description": "Acompanha compras, fusões e integrações, que costumam reabrir decisões de fornecedor.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "investimentos-anunciados",
    "familyId": "capital-e-financas",
    "name": "Investimentos anunciados",
    "description": "Encontra planos de investimento divulgados em fatos relevantes, na imprensa e em relatórios.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "situacao-financeira",
    "familyId": "capital-e-financas",
    "name": "Situação financeira e crédito",
    "description": "Observa mudanças de classificação de crédito, resultados e indicadores financeiros publicados.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "reestruturacao",
    "familyId": "capital-e-financas",
    "name": "Reestruturações",
    "description": "Detecta reestruturações e cortes anunciados, que mudam as prioridades de compra.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "novo-escritorio",
    "familyId": "expansao-e-registros",
    "name": "Novo escritório ou unidade",
    "description": "Identifica um novo endereço em vagas e registros, e as contratações que vêm em seguida.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "expansao-geografica",
    "familyId": "expansao-e-registros",
    "name": "Expansão geográfica",
    "description": "Avisa quando a empresa passa a operar num novo estado ou país.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "terrenos-imoveis",
    "familyId": "expansao-e-registros",
    "name": "Terrenos e imóveis",
    "description": "Acompanha compra e locação de terrenos, galpões e imóveis comerciais.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "alvaras-de-obras",
    "familyId": "expansao-e-registros",
    "name": "Licenças e alvarás de obras",
    "description": "Lê publicações municipais de alvarás e licenças de construção e reforma.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "registros-empresariais",
    "familyId": "expansao-e-registros",
    "name": "Registros empresariais",
    "description": "Lê alterações na junta comercial: nova atividade, capital social, filiais e sócios.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "licitacoes",
    "familyId": "expansao-e-registros",
    "name": "Licitações e contratos públicos",
    "description": "Encontra editais e contratos públicos conquistados que exigem entrega e estrutura.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "mudanca-de-ferramenta",
    "familyId": "tecnologia",
    "name": "Adoção, troca ou retirada de ferramenta",
    "description": "Detecta uma ferramenta nova nas vagas, no DNS e no site de uma Conta-alvo, e o que ela substituiu.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "tecnologia-identificada",
    "familyId": "tecnologia",
    "name": "Tecnologia identificada",
    "description": "Mapeia a tecnologia citada em registros, vagas e no código público do site.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "migracoes",
    "familyId": "tecnologia",
    "name": "Migrações anunciadas",
    "description": "Encontra anúncios de migração de nuvem, de dados ou de ERP.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "certificacoes",
    "familyId": "tecnologia",
    "name": "Certificações",
    "description": "Avisa quando a empresa busca ou conquista certificações como ISO 27001 e SOC 2.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "incidentes",
    "familyId": "tecnologia",
    "name": "Incidentes públicos de segurança",
    "description": "Acompanha incidentes divulgados publicamente, sempre com fonte e data.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "noticias-relevantes",
    "familyId": "noticias-e-iniciativas",
    "name": "Notícias relevantes",
    "description": "Filtra as notícias sobre a empresa pelos temas que importam para a sua venda.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "lancamentos",
    "familyId": "noticias-e-iniciativas",
    "name": "Lançamento de produto",
    "description": "Percebe lançamentos que exigem novos dados, integrações ou escala.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "novos-projetos",
    "familyId": "noticias-e-iniciativas",
    "name": "Novo projeto ou mudança estratégica",
    "description": "Encontra projetos e mudanças de estratégia anunciados pela liderança.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "parcerias",
    "familyId": "noticias-e-iniciativas",
    "name": "Parcerias",
    "description": "Acompanha parcerias anunciadas com fornecedores, integradores e canais.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "mencao-de-parceiro",
    "familyId": "noticias-e-iniciativas",
    "name": "Menção por parceiro ou investidor",
    "description": "Percebe quando um parceiro, agência ou investidor cita uma empresa que você deveria conhecer.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "conferencias",
    "familyId": "eventos-e-conteudo",
    "name": "Fóruns e conferências",
    "description": "Cruza listas de palestrantes e participantes com contas e cargos do ICP antes do evento.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "podcasts-entrevistas",
    "familyId": "eventos-e-conteudo",
    "name": "Podcasts e entrevistas",
    "description": "Encontra compradores falando em podcasts e entrevistas e traz o trecho que abre a conversa.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "publicacoes",
    "familyId": "eventos-e-conteudo",
    "name": "Publicações sobre dores",
    "description": "Encontra artigos e posts em que a empresa descreve uma dor ou procura uma solução.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "anuncios-linkedin",
    "familyId": "anuncios",
    "name": "Anunciando no LinkedIn",
    "description": "Avisa quando a empresa começa uma campanha na rede profissional.",
    "nicheIds": [
      "industria-fornecedores-b2b",
      "energia-e-mercado-livre",
      "logistica-e-transporte"
    ]
  },
  {
    "id": "anuncios-meta",
    "familyId": "anuncios",
    "name": "Anunciando na Meta",
    "description": "Avisa quando a empresa passa a anunciar no Facebook e no Instagram.",
    "nicheIds": [
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "corretoras-de-beneficios",
      "agro-b2b",
      "industria-fornecedores-b2b"
    ]
  },
  {
    "id": "avaliacoes",
    "familyId": "reputacao-e-concorrencia",
    "name": "Avaliações no G2 e outras plataformas",
    "description": "Acompanha avaliações suas e dos concorrentes em busca de dores citadas e papéis de compra.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "avaliacoes-google-maps",
    "familyId": "reputacao-e-concorrencia",
    "name": "Avaliações no Google Maps",
    "description": "Aponta queda de nota e reclamações repetidas, sem guardar quem avaliou.",
    "nicheIds": [
      "logistica-e-transporte",
      "industria-fornecedores-b2b",
      "agro-b2b",
      "energia-e-mercado-livre"
    ]
  },
  {
    "id": "mencoes-a-concorrentes",
    "familyId": "reputacao-e-concorrencia",
    "name": "Menções a marcas e concorrentes",
    "description": "Reúne menções públicas à sua marca e aos concorrentes feitas por pessoas das Contas-alvo.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "relatos-de-problemas",
    "familyId": "reputacao-e-concorrencia",
    "name": "Relatos de problemas",
    "description": "Reúne reclamações públicas que indicam um problema que você resolve.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "saida-de-fornecedor",
    "familyId": "reputacao-e-concorrencia",
    "name": "Saída de fornecedor",
    "description": "Percebe o logo de um concorrente saindo da página de clientes ou uma renovação que não aconteceu.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "discussoes",
    "familyId": "comunidades-e-intencao",
    "name": "Discussões em comunidades",
    "description": "Encontra perguntas e discussões públicas de pessoas das Contas-alvo sobre os seus temas.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "repositorios",
    "familyId": "comunidades-e-intencao",
    "name": "Interesse em repositórios",
    "description": "Avalia quem marca e acompanha repositórios monitorados e identifica as empresas.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "pesquisa-de-temas",
    "familyId": "comunidades-e-intencao",
    "name": "Pesquisa de temas e categorias",
    "description": "Recebe de fornecedores de dados de intenção as empresas que pesquisam os seus temas.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "interesse-em-concorrentes",
    "familyId": "comunidades-e-intencao",
    "name": "Interesse em soluções concorrentes",
    "description": "Percebe interesse público em soluções concorrentes, como comparações e avaliações.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "visitas-ao-site",
    "familyId": "comportamento-no-site",
    "name": "Visitas ao site",
    "description": "Identifica empresas que visitam o seu site e conta pessoas por empresa, não acessos.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "pagina-de-precos",
    "familyId": "comportamento-no-site",
    "name": "Visitas às páginas de preço e produto",
    "description": "Associa visitantes identificados nas páginas de preços e produto às Contas-alvo.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "paginas-especificas",
    "familyId": "comportamento-no-site",
    "name": "Páginas específicas",
    "description": "Acompanha as páginas que você escolher, como cases, integrações ou documentação.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "negociacao-parada",
    "familyId": "historico-comercial",
    "name": "Negociação parada",
    "description": "Aponta negociação sem atividade há o prazo que você definir.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "sem-resposta",
    "familyId": "historico-comercial",
    "name": "Ausência de resposta",
    "description": "Retoma Contas sem resposta há o prazo que você definir.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "proposta-recusada",
    "familyId": "historico-comercial",
    "name": "Proposta recusada",
    "description": "Traz de volta a Conta cuja proposta foi recusada há o tempo que você escolher.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "lead-oculto",
    "familyId": "testes-e-verificacoes",
    "name": "Teste de atendimento (lead oculto)",
    "description": "Simula o contato de um cliente e mede tempo e qualidade da resposta pelos seus critérios.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "erros-no-site",
    "familyId": "testes-e-verificacoes",
    "name": "Erros ou indisponibilidade no site",
    "description": "Verifica páginas fora do ar, lentas ou com erros aparentes.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "formularios",
    "familyId": "testes-e-verificacoes",
    "name": "Formulários e fluxos públicos",
    "description": "Testa formulários, agendamento e checkout públicos e registra o que falha.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "outras-verificacoes",
    "familyId": "testes-e-verificacoes",
    "name": "Outras verificações",
    "description": "Descreva uma verificação para investigar uma necessidade específica do seu mercado.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "anuncios-google",
    "familyId": "anuncios",
    "name": "Anunciando no Google",
    "description": "Avisa quando aparece o primeiro anúncio da empresa na busca ou no vídeo.",
    "nicheIds": [
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "corretoras-de-beneficios",
      "agro-b2b",
      "industria-fornecedores-b2b"
    ]
  },
  {
    "id": "publicacoes-da-empresa",
    "familyId": "presenca-publica",
    "name": "Publicações da empresa",
    "description": "Encontra posts da empresa sobre expansão, unidade nova, contratação, investimento ou certificação.",
    "nicheIds": [
      "comex-e-importacao",
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "energia-e-mercado-livre",
      "industria-fornecedores-b2b",
      "logistica-e-transporte",
      "corretoras-de-beneficios",
      "agro-b2b"
    ]
  },
  {
    "id": "nova-empresa-aberta",
    "familyId": "expansao-e-registros",
    "name": "Nova empresa aberta",
    "description": "Avisa quando abre uma empresa nova no perfil que você acompanha.",
    "nicheIds": [
      "contabilidade-e-tributario",
      "juridico-empresarial",
      "corretoras-de-beneficios"
    ]
  },
  {
    "id": "nova-cooperativa",
    "familyId": "agro",
    "name": "Nova cooperativa",
    "description": "Avisa quando uma cooperativa nova é registrada.",
    "nicheIds": [
      "agro-b2b"
    ]
  },
  {
    "id": "entrada-de-socio",
    "familyId": "expansao-e-registros",
    "name": "Entrada de sócio",
    "description": "Detecta a entrada de um sócio, sem publicar o nome da pessoa.",
    "nicheIds": [
      "contabilidade-e-tributario",
      "juridico-empresarial"
    ]
  },
  {
    "id": "mudanca-de-porte-ou-regime",
    "familyId": "expansao-e-registros",
    "name": "Mudança de porte ou regime",
    "description": "Avisa quando a empresa muda de porte ou de regime tributário.",
    "nicheIds": [
      "contabilidade-e-tributario"
    ]
  },
  {
    "id": "nova-filial-ou-sede",
    "familyId": "expansao-e-registros",
    "name": "Nova filial ou mudança de sede",
    "description": "Identifica filial nova, planta, centro de distribuição ou troca de sede.",
    "nicheIds": [
      "logistica-e-transporte",
      "industria-fornecedores-b2b",
      "energia-e-mercado-livre",
      "corretoras-de-beneficios"
    ]
  },
  {
    "id": "financiamento-bndes-finep",
    "familyId": "capital-e-financas",
    "name": "Financiamento BNDES/Finep",
    "description": "Encontra financiamentos públicos anunciados para indústria e energia.",
    "nicheIds": [
      "industria-fornecedores-b2b",
      "energia-e-mercado-livre"
    ]
  },
  {
    "id": "nova-mercadoria-importada",
    "familyId": "comercio-exterior",
    "name": "Nova mercadoria importada",
    "description": "Detecta uma mercadoria nova na pauta de importação do mercado.",
    "nicheIds": [
      "comex-e-importacao"
    ]
  },
  {
    "id": "mudanca-regulatoria-e-licenca",
    "familyId": "regulacao",
    "name": "Mudança regulatória e licença de instalação",
    "description": "Acompanha mudança de regra e licença de instalação publicadas no diário oficial.",
    "nicheIds": [
      "juridico-empresarial",
      "industria-fornecedores-b2b"
    ]
  },
  {
    "id": "processos-e-recuperacao",
    "familyId": "regulacao",
    "name": "Processos públicos e recuperação judicial",
    "description": "Detecta processo público relevante ou recuperação judicial da empresa.",
    "nicheIds": [
      "juridico-empresarial"
    ]
  },
  {
    "id": "meta-esg-publicada",
    "familyId": "energia",
    "name": "Meta ESG publicada",
    "description": "Encontra meta ambiental ou social que a empresa tornou pública.",
    "nicheIds": [
      "energia-e-mercado-livre"
    ]
  },
  {
    "id": "grupo-a-e-cnae-eletrointensivo",
    "familyId": "energia",
    "name": "Consumidor Grupo A e CNAE eletrointensivo",
    "description": "Aponta consumidor do Grupo A ainda cativo e atividade eletrointensiva.",
    "nicheIds": [
      "energia-e-mercado-livre"
    ]
  },
  {
    "id": "calendario-e-plano-safra",
    "familyId": "agro",
    "name": "Calendário de safra e Plano Safra",
    "description": "Marca a janela da safra e a liberação do Plano Safra.",
    "nicheIds": [
      "agro-b2b"
    ]
  }
]
