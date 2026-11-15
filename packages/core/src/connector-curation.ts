import type { PluginMarketplaceEntry } from "@althius/contracts";
import type { PluginCategory } from "./plugin-catalog.js";

export type CuratedConnector = {
  slug: string;
  category: PluginCategory;
  description: string;
};

export type CuratedPlugin = {
  name: string;
  category: PluginCategory;
  description: string;
};

type Row = [slug: string, category: PluginCategory, description: string];

/** Apps do Composio que servem a receita (prospecção, canais, anúncios, medição, site e conteúdo). */
const COMPOSIO_ROWS: Row[] = [
  // Vendas e CRM
  ["hubspot", "sales", "CRM: contatos, empresas, negócios e tarefas."],
  ["salesforce", "sales", "CRM: contas, oportunidades e relatórios."],
  ["pipedrive", "sales", "CRM de funil: negócios, pessoas e atividades."],
  ["zoho", "sales", "CRM da Zoho: leads, contatos e negócios."],
  ["zoho_bigin", "sales", "CRM simples da Zoho para equipes pequenas."],
  ["close", "sales", "CRM com ligações e e-mails para vendas internas."],
  ["attio", "sales", "CRM flexível: registros, listas e automações."],
  ["copper", "sales", "CRM integrado ao Google Workspace."],
  ["freshsales", "sales", "CRM da Freshworks: leads, negócios e contatos."],
  ["kommo", "sales", "CRM com conversas de mensageiros e funil."],
  ["apollo", "sales", "Base de contatos e empresas para prospecção."],
  ["clay", "sales", "Enriquecimento de dados de empresas e pessoas."],
  ["hunter", "sales", "Encontra e verifica e-mails profissionais."],
  ["zoominfo", "sales", "Dados de empresas e decisores para vendas."],
  ["lusha", "sales", "Contatos e telefones de decisores."],
  ["lemlist", "sales", "Cadências de e-mail e LinkedIn personalizadas."],
  ["instantly", "sales", "Envio de e-mails frios em escala, com aquecimento."],
  ["smartlead", "sales", "Campanhas de e-mail frio com várias caixas."],
  ["phantombuster", "sales", "Automações de extração e ações em redes sociais."],
  ["getprospect", "sales", "Busca e verificação de e-mails de prospects."],
  ["crunchbase", "sales", "Dados de empresas, rodadas e investidores."],
  ["gong", "sales", "Gravação e análise de ligações de vendas."],
  ["aircall", "sales", "Telefonia na nuvem para times de vendas."],
  ["dialpad", "sales", "Ligações e mensagens com transcrição por IA."],
  ["docusign", "sales", "Assinatura eletrônica de contratos."],
  ["pandadoc", "sales", "Propostas, cotações e contratos com assinatura."],
  // Comunicação
  ["gmail", "communication", "Ler, redigir, enviar e organizar e-mails."],
  ["outlook", "communication", "E-mails e agenda do Microsoft 365."],
  ["whatsapp", "communication", "API oficial do WhatsApp Business: mensagens e modelos."],
  ["instagram", "communication", "Publicar e responder mensagens e comentários."],
  ["linkedin", "communication", "Publicar posts e ler perfil e empresa."],
  ["telegram", "communication", "Enviar e receber mensagens de bots."],
  ["slack", "communication", "Mensagens, canais e arquivos do Slack."],
  ["microsoft_teams", "communication", "Chats, canais e reuniões do Teams."],
  ["zoom", "communication", "Reuniões, gravações e participantes."],
  ["googlemeet", "communication", "Reuniões do Google Meet."],
  ["intercom", "communication", "Conversas com clientes e suporte."],
  // Marketing, anúncios, SEO, e-mail em massa, site e conteúdo
  ["semrush", "marketing", "Pesquisa de palavras-chave, concorrentes e SEO."],
  ["ahrefs", "marketing", "Backlinks, palavras-chave e análise de sites."],
  ["ahrefs_mcp", "marketing", "Ahrefs com mais ferramentas de SEO e auditoria."],
  ["semrush_mcp", "marketing", "Semrush: palavras-chave e domínios."],
  ["moz", "marketing", "Autoridade de domínio e métricas de SEO."],
  ["peec_ai_mcp", "marketing", "Visibilidade da marca em respostas de IA (GEO)."],
  ["adyntel", "marketing", "Biblioteca de anúncios de concorrentes."],
  ["googleads", "marketing", "Campanhas, palavras-chave e relatórios do Google Ads."],
  ["metaads", "marketing", "Campanhas e públicos do Facebook e Instagram Ads."],
  ["facebook", "marketing", "Páginas e publicações do Facebook."],
  ["linkedin_ads", "marketing", "Campanhas e relatórios do LinkedIn Ads."],
  ["twitter", "marketing", "Publicar e ler posts no X."],
  ["youtube", "marketing", "Vídeos, canais e estatísticas."],
  ["reddit", "marketing", "Posts e comunidades para sinais de intenção."],
  ["mailchimp", "marketing", "Listas, campanhas e automações de e-mail."],
  ["klaviyo", "marketing", "E-mail e SMS segmentados por comportamento."],
  ["active_campaign", "marketing", "Automação de marketing e CRM."],
  ["brevo", "marketing", "E-mail, SMS e automações de marketing."],
  ["sendgrid", "marketing", "Envio de e-mails transacionais e em massa."],
  ["customerio", "marketing", "Mensagens disparadas por eventos e comportamento."],
  ["mailerlite", "marketing", "Newsletters, formulários e páginas de captura."],
  ["resend", "marketing", "Envio de e-mails por API."],
  ["rd_station_marketing", "marketing", "Automação de marketing da RD Station."],
  ["hashnode", "marketing", "Publicar artigos em blog técnico."],
  ["typefully", "marketing", "Rascunhos e agendamento de posts."],
  ["wordpress_com", "marketing", "Posts e páginas do WordPress.com."],
  ["webflow", "marketing", "Sites, coleções e conteúdo do Webflow."],
  ["wix", "marketing", "Sites, produtos e conteúdo do Wix."],
  ["contentful", "marketing", "CMS: conteúdo estruturado para sites."],
  ["sanity", "marketing", "CMS: conteúdo editável em tempo real."],
  ["shopify", "marketing", "Loja virtual: produtos, pedidos e clientes."],
  // Dados, medição e coleta
  ["apify", "data", "Extração de dados da web com robôs prontos."],
  ["exa", "data", "Busca na web feita para agentes de IA."],
  ["firecrawl", "data", "Rastreia sites e extrai o conteúdo em texto."],
  ["serpapi", "data", "Resultados de busca do Google em formato estruturado."],
  ["builtwith", "data", "Descobre as tecnologias usadas por um site."],
  ["similarweb_digitalrank_api", "data", "Ranking de tráfego de sites."],
  ["dataforseo", "data", "Resultados de busca, palavras-chave e backlinks por API."],
  ["google_analytics", "data", "Tráfego, conversões e comportamento no site."],
  ["google_search_console", "data", "Desempenho do site na busca do Google."],
  ["mixpanel", "data", "Análise de eventos e funis de produto."],
  ["posthog", "data", "Análise de produto, funis e gravações de sessão."],
  ["amplitude", "data", "Análise de comportamento e retenção."],
  // Produtividade, agenda e reunião
  ["googlecalendar", "productivity", "Eventos, convites e disponibilidade."],
  ["googletasks", "productivity", "Listas e tarefas do Google."],
  ["calendly", "productivity", "Agendamento de reuniões por link."],
  ["cal", "productivity", "Agendamento de reuniões de código aberto."],
  ["fireflies", "productivity", "Transcrição e resumo de reuniões."],
  ["googledocs", "productivity", "Criar e editar documentos."],
  ["googlesheets", "productivity", "Ler e editar planilhas."],
  ["googledrive", "productivity", "Arquivos e pastas do Google Drive."],
  ["googleslides", "productivity", "Criar e editar apresentações."],
  ["notion", "productivity", "Páginas, bancos de dados e notas."],
  ["airtable", "productivity", "Bases de dados em formato de planilha."],
  ["monday", "productivity", "Quadros de projetos e fluxos de trabalho."],
  // Finanças, design e código
  ["stripe", "finance", "Pagamentos, assinaturas e clientes."],
  ["quickbooks", "finance", "Contabilidade: faturas, clientes e despesas."],
  ["canva", "design", "Criar designs e artes para campanhas."],
  ["framer", "design", "Sites e páginas visuais."],
  ["github", "code", "Repositórios, issues e pull requests."],
  ["vercel", "code", "Publicar e acompanhar sites e aplicações."],
  ["cloudflare", "code", "DNS, domínios e proteção de sites."],
];

/** Plugins do Althius (registros Cursor e xAI) que ficam listados: de receita, fora do Composio e testados no OAuth. */
const PLUGIN_ROWS: Row[] = [
  ["juicebox", "sales", "Encontra candidatos e contatos por busca em linguagem natural."],
  ["amplemarket", "sales", "Prospecção e cadências de vendas com dados de contato."],
  ["outreach", "sales", "Cadências de vendas, tarefas e conversas."],
  ["highlevel", "sales", "CRM e automação de marketing para agências."],
  ["profound", "marketing", "Visibilidade e citações da marca em respostas de IA (GEO)."],
  ["similarweb", "marketing", "Tráfego e desempenho de sites e concorrentes."],
  ["meltwater", "marketing", "Monitoramento de mídia e menções à marca."],
  ["tiktok-for-business", "marketing", "Campanhas e relatórios do TikTok Ads."],
  ["pitchbook", "data", "Dados de empresas, rodadas e investidores."],
  ["circleback", "productivity", "Notas e tarefas de reuniões."],
  ["guru", "productivity", "Base de conhecimento da empresa para o time."],
  ["ringcentral-phone", "communication", "Ligações e mensagens de voz da RingCentral."],
];

/** Servidores MCP remotos oficiais que o usuário conecta direto, com o login do próprio serviço (OAuth do MCP). */
export type CuratedMcpServer = { slug: string; name: string; endpoint: string };

export const CURATED_MCP_SERVERS: readonly CuratedMcpServer[] = [
  // Único endereço oficial do MCP do Higgsfield (imagens e vídeos); gasta os créditos da conta de quem conecta.
  { slug: "higgsfield", name: "Higgsfield", endpoint: "https://mcp.higgsfield.ai/mcp" },
];

export const CURATED_COMPOSIO_CONNECTORS: readonly CuratedConnector[] = COMPOSIO_ROWS.map(
  ([slug, category, description]) => ({ slug, category, description }),
);

export const CURATED_PLUGINS: readonly CuratedPlugin[] = PLUGIN_ROWS.map(
  ([name, category, description]) => ({ name, category, description }),
);

const CONNECTOR_BY_SLUG = new Map(
  CURATED_COMPOSIO_CONNECTORS.map((connector) => [connector.slug, connector]),
);

function brandKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const PLUGIN_BY_BRAND = new Map(CURATED_PLUGINS.map((plugin) => [brandKey(plugin.name), plugin]));

export function curatedConnector(slug: string): CuratedConnector | undefined {
  return CONNECTOR_BY_SLUG.get(slug.trim().toLowerCase());
}

export function curatedPlugin(
  entry: Pick<PluginMarketplaceEntry, "name">,
): CuratedPlugin | undefined {
  return PLUGIN_BY_BRAND.get(brandKey(entry.name));
}

export function isPluginVisible(entry: Pick<PluginMarketplaceEntry, "name">): boolean {
  return curatedPlugin(entry) !== undefined;
}

/**
 * Strips "MCP" suffix and variants (e.g. " MCP", " (MCP)", "_mcp") from user-facing connector names.
 * The internal connection protocol is an implementation detail, not the product name.
 * e.g., "Ahrefs MCP" -> "Ahrefs", "Semrush MCP" -> "Semrush".
 */
export function sanitizeConnectorName(name: string): string {
  if (!name) return "";
  return name
    .replace(/\s*\(MCP\)$/i, "")
    .replace(/\s+MCP$/i, "")
    .trim();
}
