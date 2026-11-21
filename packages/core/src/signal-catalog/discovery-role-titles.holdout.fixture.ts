import type { LabeledJobTitle } from "./discovery-role-titles.fixture.js";

/**
 * Job titles labeled by hand, with the same meaning as the tuning set, and kept apart from it: no change to the
 * families is made by looking at what this set gets wrong. It measures how the classifier does on titles it was never
 * tuned on; a title it misses is fixed with a general rule checked on the tuning set, never by adding it here or there.
 */
export const HELD_OUT_JOB_TITLES: readonly LabeledJobTitle[] = [
  { roles: ["SDR"], title: "SDR - Pré-vendas B2B", relevant: true },
  { roles: ["SDR"], title: "Pré-vendedor Inbound", relevant: true },
  { roles: ["SDR"], title: "Representante de Pré-Vendas", relevant: true },
  { roles: ["SDR"], title: "Inside Sales Júnior", relevant: true },
  { roles: ["SDR"], title: "LDR - Lead Development Representative", relevant: true },
  { roles: ["SDR"], title: "Head de Pré-Vendas", relevant: false },
  { roles: ["SDR"], title: "Social Media", relevant: false },
  { roles: ["SDR"], title: "Operador de Cobrança", relevant: false },
  { roles: ["SDR"], title: "Atendente de Telemarketing Receptivo", relevant: false },

  { roles: ["Gerente comercial"], title: "Gerente Comercial Regional", relevant: true },
  { roles: ["Gerente comercial"], title: "Gerente de Vendas B2B", relevant: true },
  { roles: ["Gerente comercial"], title: "Diretora Comercial e de Expansão", relevant: true },
  { roles: ["Gerente comercial"], title: "Gerente de Vendas Varejo e Atacado", relevant: true },
  { roles: ["Gerente comercial"], title: "Supervisor Comercial", relevant: true },
  { roles: ["Gerente comercial"], title: "Gerente Administrativo Financeiro", relevant: false },
  { roles: ["Gerente comercial"], title: "Gerente de Recursos Humanos", relevant: false },
  { roles: ["Gerente comercial"], title: "Gerente Industrial", relevant: false },
  { roles: ["Gerente comercial"], title: "Gerente de Projetos", relevant: false },

  { roles: ["Closer"], title: "Executivo de Vendas", relevant: true },
  { roles: ["Closer"], title: "Account Executive Enterprise", relevant: true },
  { roles: ["Closer"], title: "Key Account Manager", relevant: true },
  { roles: ["Closer"], title: "Executiva de Vendas B2B", relevant: true },
  { roles: ["Closer"], title: "Analista de Contas a Pagar", relevant: false },
  { roles: ["Closer"], title: "Gerente de Conta Bancária", relevant: false },
  { roles: ["Closer"], title: "Atendente de Recepção", relevant: false },

  { roles: ["vendas em geral"], title: "Vendedor Técnico", relevant: true },
  { roles: ["vendas em geral"], title: "Representante Comercial PJ", relevant: true },
  { roles: ["vendas em geral"], title: "Consultora de Vendas Externa", relevant: true },
  { roles: ["vendas em geral"], title: "Vendedora", relevant: true },
  { roles: ["vendas em geral"], title: "Coordenadora Comercial", relevant: true },
  { roles: ["vendas em geral"], title: "Repositor de Mercadorias", relevant: false },
  { roles: ["vendas em geral"], title: "Atendente de Lanchonete", relevant: false },
  { roles: ["vendas em geral"], title: "Analista de Marketing", relevant: false },
  { roles: ["vendas em geral"], title: "Conferente de Mercadorias", relevant: false },

  { roles: ["advogado em geral"], title: "Advogado Tributarista", relevant: true },
  { roles: ["advogado em geral"], title: "Advogada Pleno - Societário", relevant: true },
  { roles: ["advogado em geral"], title: "Advogado Cível Pleno", relevant: true },
  { roles: ["advogado em geral"], title: "Assessor Jurídico", relevant: true },
  { roles: ["advogado em geral"], title: "Coordenador do Jurídico", relevant: true },
  { roles: ["advogado em geral"], title: "Office Boy", relevant: false },
  { roles: ["advogado em geral"], title: "Analista Contábil Sênior", relevant: false },
  { roles: ["advogado em geral"], title: "Corretor de Imóveis", relevant: false },

  { roles: ["Advogado sênior"], title: "Advogado Sênior Trabalhista", relevant: true },
  { roles: ["Advogado sênior"], title: "Advogada Sênior", relevant: true },
  { roles: ["Advogado sênior"], title: "Advogado Sr - Contencioso", relevant: true },
  { roles: ["Advogado sênior"], title: "Advogada Pleno", relevant: false },
  { roles: ["Advogado sênior"], title: "Estagiário de Direito", relevant: false },
  { roles: ["Advogado sênior"], title: "Analista Sênior de RH", relevant: false },

  { roles: ["Tech Lead"], title: "Tech Lead .NET", relevant: true },
  { roles: ["Tech Lead"], title: "Líder Técnico", relevant: true },
  { roles: ["Tech Lead"], title: "Technical Lead - Backend", relevant: true },
  { roles: ["Tech Lead"], title: "Lead Software Engineer", relevant: true },
  { roles: ["Tech Lead"], title: "Técnico em Eletrônica", relevant: false },
  { roles: ["Tech Lead"], title: "Líder de Produção", relevant: false },
  { roles: ["Tech Lead"], title: "Desenvolvedor Júnior", relevant: false },

  { roles: ["Desenvolvedor em geral"], title: "Desenvolvedor Front-end React", relevant: true },
  { roles: ["Desenvolvedor em geral"], title: "Software Developer", relevant: true },
  { roles: ["Desenvolvedor em geral"], title: "Programador Delphi", relevant: true },
  { roles: ["Desenvolvedor em geral"], title: "Desenvolvedora iOS", relevant: true },
  { roles: ["Desenvolvedor em geral"], title: "Engenheiro de Software Pleno", relevant: true },
  { roles: ["Desenvolvedor em geral"], title: "Desenvolvedor de Fornecedores", relevant: false },
  { roles: ["Desenvolvedor em geral"], title: "Técnico de Suporte N2", relevant: false },
  { roles: ["Desenvolvedor em geral"], title: "Designer Gráfico", relevant: false },

  { roles: ["Analista de dados"], title: "Analista de Dados Sênior - Power BI", relevant: true },
  { roles: ["Analista de dados"], title: "Cientista de Dados Pleno", relevant: true },
  { roles: ["Analista de dados"], title: "Business Intelligence Analyst", relevant: true },
  { roles: ["Analista de dados"], title: "Engenheira de Dados Sênior", relevant: true },
  { roles: ["Analista de dados"], title: "Analista de Dados Cadastrais", relevant: false },
  { roles: ["Analista de dados"], title: "Analista de Folha de Pagamento", relevant: false },
  { roles: ["Analista de dados"], title: "Analista de Infraestrutura", relevant: false },

  { roles: ["Motorista"], title: "Motorista de Van", relevant: true },
  { roles: ["Motorista"], title: "Motorista Categoria E", relevant: true },
  { roles: ["Motorista"], title: "Motorista de Entregas", relevant: true },
  { roles: ["Motorista"], title: "Instrutor de Autoescola", relevant: false },
  { roles: ["Motorista"], title: "Mecânico de Caminhão", relevant: false },
  { roles: ["Motorista"], title: "Operador de Retroescavadeira", relevant: false },

  { roles: ["Analista de comércio exterior"], title: "Analista de Comex", relevant: true },
  { roles: ["Analista de comércio exterior"], title: "Analista de Importação", relevant: true },
  {
    roles: ["Analista de comércio exterior"],
    title: "Analista de Exportação Pleno",
    relevant: true,
  },
  {
    roles: ["Analista de comércio exterior"],
    title: "Assistente de Comércio Exterior",
    relevant: true,
  },
  { roles: ["Analista de comércio exterior"], title: "Analista de E-commerce", relevant: false },
  { roles: ["Analista de comércio exterior"], title: "Comprador Técnico", relevant: false },
];
