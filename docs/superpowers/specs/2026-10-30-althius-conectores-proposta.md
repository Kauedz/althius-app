# Althius: proposta de catálogo de conectores (para aprovação)

Data: 2026-10-30. Status: **partes A, A2, C e D implementadas em 2026-10-30** (ver "Estado da implementação" no fim); a Parte B (WhatsApp e LinkedIn via Unipile) fica para o projeto 2. Não commitar (pasta no `.git/info/exclude`).

## O problema

O Composio expõe **1.714 conectores** e o Althius mostra todos no catálogo. Para um Revenue OS (GTM, SLG, MLG, PLG) a maioria é ruído (ferramentas de desenvolvedor, banco de dados, vídeo, contabilidade, monitoramento de servidor etc.).

## O que muda (descrição para aprovar)

**Parte A, catálogo curado (mudança pequena).**
- O catálogo passa a mostrar **só uma lista permitida** de conectores do Composio (abaixo), em vez dos 1.714.
- O filtro entra onde o catálogo é carregado (`loadDirectory` em `packages/adapters/src/composio-connector.ts`) e a conexão também recusa o que não estiver na lista, para um conector escondido não ser conectável por chamada direta.
- O que já estiver **conectado** continua visível (o Gmail do Kauê, por exemplo).
- A lista fica num único arquivo de dados, fácil de editar, sem variável de ambiente nova.
- O conector `unipile` do Composio fica **escondido** (ele só lista contas; ver Parte B).

**Parte B, WhatsApp e LinkedIn como conectores normais, com o Unipile por trás (projeto 2, mudança maior).**
- Dois conectores novos no catálogo, com o mesmo aspecto dos demais: **WhatsApp** e **LinkedIn**. O usuário clica em Conectar e usa a autenticação hospedada do Unipile (QR code no WhatsApp, login no LinkedIn). O Unipile não aparece para ele.
- O **WhatsApp Business (API oficial)** do Composio continua existindo, com esse nome, para as empresas que quiserem o canal oficial (WABA ID). Para não confundir: "WhatsApp" = pessoal via Unipile; "WhatsApp Business API" = oficial via Composio.
- Atrás do conector fica um **adaptador do Unipile** no worker (envio, leitura de conversas, webhooks de resposta, tetos diários por canal e reconexão), portado do que o Althius já tem para v1 e v2. Trocar de conta Unipile é trocar a chave de API na configuração.
- **Teste:** o Unipile dá 7 dias grátis sem cartão. **Só criar a conta Unipile quando o adaptador estiver pronto para testar**, senão os 7 dias passam sem uso.

## Lista permitida proposta (89 conectores)

Critério: serve a prospecção, enriquecimento, canais de contato, anúncios, medição, agenda e reunião, marketing, site e conteúdo, ou proposta e pagamento. Edite à vontade: tire o que não quer, ponha o que falta.

**CRM e vendas (12):** hubspot, salesforce, pipedrive, zoho, zoho_bigin, close, attio, copper, freshsales, kommo, monday, airtable.

**Prospecção e enriquecimento (20):** apollo, apify, clay, hunter, zoominfo, lusha, lemlist, instantly, smartlead, phantombuster, exa, firecrawl, serpapi, semrush, ahrefs, builtwith, getprospect, adyntel, crunchbase, similarweb_digitalrank_api.

**Canais e mensagens (11):** gmail, outlook, whatsapp (API oficial), instagram, linkedin (só posts e perfil), telegram, slack, microsoft_teams, zoom, googlemeet, intercom.

**Anúncios, mídia e medição (12):** googleads, metaads, facebook, linkedin_ads, tiktok, twitter, youtube, google_analytics, google_search_console, mixpanel, posthog, amplitude.

**Agenda, reunião e voz (8):** googlecalendar, calendly, cal, fireflies, gong, googletasks, aircall, dialpad.

**Marketing e e-mail em massa (9):** mailchimp, klaviyo, active_campaign, brevo, sendgrid, customerio, mailerlite, resend, rd_station_marketing.

**Site, SEO e conteúdo (13):** webflow, wix, wordpress_com, shopify, github, vercel, cloudflare, notion, googledocs, googlesheets, googledrive, googleslides, canva. (Pertencem ao projeto 5; pode esconder agora e liberar depois.)

**Propostas, contratos e pagamento (4):** docusign, pandadoc, stripe, quickbooks.

## Não existem no Composio (verificado na API)

Bitrix24, Ploomes, Agendor, Pipefy, RD Station CRM (só existe o RD Station Marketing), Twilio, Snov, Outreach, Salesloft, ConvertKit, Mercado Pago, Asaas, Conta Azul. Se algum for necessário, entra depois como conector próprio (MCP, OpenAPI ou adaptador), fora do Composio.

## Escondidos por padrão (exemplos)

Todo o resto: ferramentas de desenvolvedor, MCPs genéricos, bancos de dados, imagem e vídeo, monitoramento, contabilidade (menos QuickBooks), RH, e-commerce (menos Shopify), segurança e TI, entre outros.

## Decisões do Kauê (2026-10-30)

- A lista base de 89 foi aceita ("Ok"), com os ajustes abaixo.
- **Nada do catálogo fica escondido além dos 1.714 menos a lista**: o grupo "Site, SEO e conteúdo" fica **visível** agora.
- Os nomes **"WhatsApp"** (Unipile) e **"WhatsApp Business API"** (oficial) estão bons.
- **Unipile é uma conta única da plataforma**, do Kauê, configurada no servidor (chave de API e segredo do webhook nas variáveis de ambiente ou no cofre de segredos). **Não existe tela no app para trocar essa conta**; trocar é mudar a configuração e reiniciar. Todos os usuários conectam as próprias contas de canal (LinkedIn, WhatsApp) **dentro** dessa conta Unipile, e o Kauê paga. Isso confirma a ADR 0015 do Althius (uma conta Unipile ativa por vez, global).
- **Conectores futuros, fora do Composio** (backlog, entram como conector próprio quando forem necessários): Bitrix24, Ploomes, Agendor, Pipefy, RD Station CRM, Snov.io. O Pipedrive já existe no Composio e está na lista.

## Acréscimos propostos para SEO, site, conteúdo e GEO (aguardam confirmação)

O app hoje já cobre isto: busca e leitura de páginas embutidas nos bots, o catálogo de plugins do Althius (Semrush, Ahrefs, Similarweb, Framer, Canva, GoDaddy, Beehiiv, Buffer, Meltwater e a **Profound**, de visibilidade em IA) e o Composio. Do Composio, ainda fora da lista, sugiro incluir:

- **SEO e dados de busca:** dataforseo (312 ferramentas: SERP, palavras-chave, backlinks), moz, ahrefs_mcp, semrush_mcp.
- **GEO (visibilidade em IA):** peec_ai_mcp (84 ferramentas).
- **Site e CMS:** framer (156), contentful, sanity.
- **Conteúdo e comunidade:** hashnode, typefully, reddit (também serve ao sinal de "comunidades e intenção").

Lacunas verificadas: **Ghost e Squarespace não existem** no Composio; **WordPress.com tem só 11 ferramentas** e o WordPress hospedado por conta própria não está coberto. Total com os acréscimos: **99 conectores** (os 89 da lista base, menos o `tiktok` do Composio, que sai porque fica o plugin `tiktok-for-business`, mais os 11 acréscimos).

## Catálogo de plugins do Althius (descrição para aprovar)

**De onde vêm:** dois registros públicos do GitHub, `cursor/plugins` (128 plugins) e `xai-org/plugin-marketplace` (36). A tela já mostra uma marca só uma vez (se há app gerenciado equivalente, o plugin some), mas casa só pelo nome exato, e a lista nova do Composio vai esconder apps, o que faria plugins duplicados reaparecerem.

**O que foi medido (2026-10-30):** testei o servidor MCP de cada plugin da Cursor. Dos 128: **71 aceitam registro automático** (funcionam), **15 exigem ID de cliente** (github, zoom, hubspot, x, docusign, wrike, smartsheet, outlook-calendar, outlook, sharepoint, onedrive, teams, x-ads, power-bi, jobber), 26 não têm servidor MCP, e o resto usa endereço do próprio usuário ou deu erro. **Ressalva:** os servidores do Google (gmail, google-calendar, BigQuery) aparecem como "abertos" no meu teste, mas o Gmail já provou que pede ID de cliente, então essa categoria não é confiável e eu não a uso como prova.

**Regra proposta:** um plugin só aparece se (1) não tem app equivalente no Composio, usando também uma tabela de apelidos (whatsapp-business com whatsapp, zoho-crm com zoho, teams com microsoft_teams, quickbooks-online com quickbooks, x com twitter, shopify-store com shopify, otter com otter_ai_mcp, google-ads com googleads, meta-ads com metaads); (2) passou no teste de registro automático; e (3) está numa lista curta de receita. Nada é apagado: o plugin só deixa de ser listado, e quem já o instalou continua usando.

**Plugins que ficam (12):** profound (GEO), juicebox e amplemarket (prospecção), outreach (cadência), highlevel (CRM), similarweb (tráfego), meltwater (mídia), pitchbook (dados de empresa), circleback (notas de reunião), tiktok-for-business (anúncios), guru (base de conhecimento) e ringcentral-phone (ligações). Todos passaram no teste de registro; **nenhum foi conectado de fato**, então o primeiro teste real é seu.

**Escondidos:** os 15 que pedem ID de cliente (a maioria já tem equivalente no Composio), os servidores do Google (o Composio cobre), todo o registro da xAI (ferramentas de desenvolvedor, o que não duplica já existe no Composio) e o que não é de receita (negociação de ações, e-commerce de entrega etc.).

**Ponto de atenção:** o TikTok existe nos dois lados. O do Composio exige app próprio; o plugin passou no teste. Proponho **ficar com o plugin** e tirar o `tiktok` da lista do Composio.

## Organização na tela e tradução (descrição para aprovar)

- A grade solta "More apps" desaparece. Os apps do Composio passam a aparecer **nas mesmas categorias dos plugins** (Produtividade, Comunicação, Vendas e CRM, Marketing, Finanças, Recrutamento e RH, Design, Desenvolvedor, Dados, Segurança e Ops), com a busca funcionando como hoje. Usa as 10 categorias que o app já tem.
- Cada conector da lista leva a sua **categoria**, um **nome** e uma **descrição curta em português**, num arquivo único de dados (lista permitida do Composio e plugins que ficam). Descrições de fontes externas que não estiverem nesse arquivo continuam como vêm.
- **Tradução:** completar os **488 textos sem tradução** do português do Brasil (de 1.458), o que inclui "More apps", "Use in this bot", "View source", "Reconnect", "Productivity" e "Sign-in cancelled", e deixar o português do Brasil como idioma padrão da interface.

## Ordem de implementação proposta

1. **Parte A:** catálogo curado do Composio (100) com categorias, nomes e descrições em português, e recusa de conexão fora da lista.
2. **Parte A2:** regras de visibilidade dos plugins (apelidos, 12 que ficam, resto escondido).
3. **Parte C:** categorias unificadas na tela, sem "More apps".
4. **Parte D:** tradução pt-BR completa e idioma padrão.
5. **Parte B:** conectores WhatsApp e LinkedIn via Unipile (projeto 2, quando o adaptador estiver pronto).

## Estado da implementação (2026-10-30)

**Feito, com testes:**
- Dados curados em `packages/core/src/connector-curation.ts`: 99 conectores do Composio e 12 plugins, cada um com categoria e descrição em português. Edite essa tabela para tirar ou pôr conectores.
- Catálogo do Composio filtrado e decorado no adaptador (`composio-connector.ts`); a conexão recusa o que está fora da lista, exceto apps que o usuário já tinha conectado. Os campos `category` e `description` entram no contrato de catálogo, como opcionais.
- Plugins do Althius: só os 12 de receita aparecem; os demais ficam sem listagem, sem apagar nada. A lista de recomendados passou a ser de receita.
- Tela de Integrações: sem a grade "More apps"; apps do Composio e plugins aparecem juntos por categoria.
- Tradução: o português do Brasil passou de 487 textos vazios para 0 (1.456 de 1.456), e o catálogo compila.

**Verificado:** testes de `core` (fora de `node/`), `contracts`, `web/src/lib` e dos conectores do Composio; tipos de `core`, `contracts`, `adapters`, `api` e `web`; estilo (biome) nos arquivos alterados.

**Não verificado:**
- (Resolvido) A tela de Integrações no navegador foi **conferida pelo Kauê em 2026-10-30**: categorias, plugins escondidos, sem "More apps" e textos em português.
- Se os 12 plugins que ficam conectam de verdade (passaram só no teste de registro automático do OAuth).
- O idioma padrão do build de produção (hoje só em `apps/web/.env.local`, arquivo local ignorado pelo git).

**Falhas de teste que já existiam e não vêm deste plano:** `packages/core/src/node/` (`desktop-runtime`, `terminal-server`, `shutdown-signals`) falha no Windows por soquetes Unix, pty e sinais; essa pasta ficou fora das execuções.
