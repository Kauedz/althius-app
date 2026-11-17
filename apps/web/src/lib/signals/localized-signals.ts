import type { SignalFamily, SignalType } from "@althius/core/signal-catalog";
import { useLingui } from "@lingui/react/macro";

/**
 * Localizes signal catalog families, types, and kinds using Lingui with English source strings.
 * Falls back to the catalog's original Portuguese text when an entry is not mapped.
 */
export function useLocalizedSignals() {
  const { t } = useLingui();

  const families: Record<string, string> = {
    "pessoas-e-equipes": t`People and teams`,
    "noticias-e-presenca": t`News and presence`,
    "reputacao-e-mercado": t`Reputation and market`,
    "registros-e-contratos": t`Registrations and contracts`,
    "relacionamento-e-testes": t`Relationship and testing`,
  };

  const types: Record<string, { name: string; description: string }> = {
    vagas: {
      name: t`Job openings`,
      description: t`Open jobs at the company, by role or department.`,
    },
    movimentacao: {
      name: t`People movements`,
      description: t`Who joins, leaves, or changes roles at the company and among its buyers.`,
    },
    noticias: {
      name: t`News`,
      description: t`What appeared in the press about the company, of the type you select.`,
    },
    anuncios: {
      name: t`Advertisements`,
      description: t`Ads the company is running, in the channels you select.`,
    },
    publicacoes: {
      name: t`Publications and content`,
      description: t`What the company publishes, by channel.`,
    },
    reputacao: {
      name: t`Reputation`,
      description: t`What customers say about the company: reviews and reported issues.`,
    },
    mencoes: {
      name: t`Mentions and competitors`,
      description: t`When the company is mentioned alongside a brand, a competitor, or a problem.`,
    },
    tecnologia: {
      name: t`Technology`,
      description: t`Tools the company adopts, switches, or abandons.`,
    },
    registro: {
      name: t`Federal Revenue records`,
      description: t`Official company records: new entities, branches, and geographic expansion.`,
    },
    licitacoes: {
      name: t`Public contracts`,
      description: t`Contracts signed in the national public procurement registry (PNCP).`,
    },
    "financiamento-bndes-finep": {
      name: t`BNDES/Finep financing`,
      description: t`Financing agreements contracted with BNDES.`,
    },
    "processos-judiciais": {
      name: t`Lawsuits`,
      description: t`Cases where the company is plaintiff or defendant, in the courts.`,
    },
    "divida-ativa": {
      name: t`Active debt`,
      description: t`Debts registered against the company and what they add up to, in the official registry.`,
    },
    "compensacao-tributaria": {
      name: t`Tax offsets`,
      description: t`Refund requests and offset declarations the company filed with the tax authority.`,
    },
    frota: {
      name: t`Vehicle fleet`,
      description: t`Vehicles registered under the company's CNPJ: how many and of what type.`,
    },
    "loja-virtual": {
      name: t`Online store`,
      description: t`Companies that sell online, with the store's address.`,
    },
    "cadastro-pat": {
      name: t`Meal voucher registry`,
      description: t`Whether the company is in the Workers' Meal Program, and with what data.`,
    },
    reengajamento: {
      name: t`Re-engagement`,
      description: t`Accounts that cooled off: stalled negotiations, no replies, or rejected proposals.`,
    },
    "lead-oculto": {
      name: t`Mystery shopper test`,
      description: t`A mystery lead reaches out to the company and evaluates response quality.`,
    },
  };

  const kinds: Record<string, string> = {
    "abertura-de-vagas": t`Job openings by role`,
    "primeira-contratacao": t`First role hire`,
    "crescimento-de-equipes": t`Hiring in volume (3+ open roles)`,
    "contratacao-gtm-revops": t`Sales, marketing, and RevOps`,
    "dores-em-vagas": t`Pains and projects described in postings`,
    "nova-lideranca": t`New leadership`,
    promocoes: t`Promotion or departure`,
    "antigos-compradores": t`Past buyer at another company`,
    rodadas: t`Investment funding`,
    "fusoes-aquisicoes": t`Merger or acquisition`,
    "investimentos-anunciados": t`Announced investment`,
    reestruturacao: t`Restructuring`,
    incidentes: t`Security incident`,
    lancamentos: t`Product launch`,
    "novos-projetos": t`New project or strategic initiative`,
    parcerias: t`Partnership`,
    "processos-e-recuperacao": t`Litigation or bankruptcy recovery`,
    "terrenos-imoveis": t`Facilities and new site`,
    "noticias-relevantes": t`Any news`,
    "anuncios-meta": t`Meta (Facebook and Instagram)`,
    "anuncios-google": t`Google`,
    "anuncios-linkedin": t`LinkedIn`,
    "publicacoes-linkedin": t`LinkedIn posts`,
    "publicacoes-da-empresa": t`Instagram and Facebook`,
    "podcasts-entrevistas": t`Videos and podcasts`,
    conferencias: t`Events and conferences`,
    "avaliacoes-google-maps": t`Google Maps`,
    avaliacoes: t`Reclame Aqui`,
    "relatos-de-problemas": t`Issue reports`,
    "mencoes-a-concorrentes": t`Brand or competitor`,
    "saida-de-fornecedor": t`Vendor replacement`,
    discussoes: t`Community discussions`,
    "mudanca-de-ferramenta": t`Tool adoption or change`,
    migracoes: t`Announced migration`,
    certificacoes: t`Certification`,
    "nova-empresa-aberta": t`New company opened (90 days)`,
    "nova-filial-ou-sede": t`New branch opened (Receita Federal)`,
    "expansao-geografica": t`Expansion: branch in another state`,
    "negociacao-parada": t`Stalled negotiation`,
    "sem-resposta": t`No reply`,
    "proposta-recusada": t`Rejected proposal`,
  };

  return {
    localizeFamily: (
      family: SignalFamily | { id: string; name: string },
    ): { id: string; name: string } => ({
      id: family.id,
      name: families[family.id] ?? family.name,
    }),
    localizeType: (
      type: SignalType | { id: string; name: string; description?: string },
    ): { name: string; description: string } => {
      const mapped = types[type.id];
      return {
        name: mapped?.name ?? type.name,
        description: mapped?.description ?? type.description ?? "",
      };
    },
    localizeKind: (kind: { id: string; name: string }): { id: string; name: string } => ({
      id: kind.id,
      name: kinds[kind.id] ?? kind.name,
    }),
  };
}
