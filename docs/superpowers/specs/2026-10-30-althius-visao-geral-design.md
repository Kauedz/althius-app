# Althius: visão geral do produto (documento-guarda-chuva)

Data: 2026-10-30. Status: **aprovado pelo Kauê em 2026-10-30**. Não commitar: a pasta está no `.git/info/exclude` porque o `origin` deste checkout é o repositório público do Althius.

Este documento fixa a visão e as decisões já tomadas. Ele **não** é o plano de nenhum projeto: cada um dos cinco projetos abaixo ganha o seu próprio documento de design, nesta ordem, antes de qualquer código.

Convenção: **[Decisão]** foi dita ou confirmada pelo Kauê. **[Chamada minha]** é palpite de quem escreveu e vale até ele corrigir.

Siglas: **ICP** perfil de cliente ideal. **TAM** mercado total endereçável. **SLG** crescimento puxado por vendas (prospecção ativa). **MLG** crescimento puxado por marketing (mídia paga, SEO, GEO). **Aderência (Fit)** nota de quanto uma conta combina com o ICP. **Conta quente** conta que recebeu um sinal nos últimos 30 dias.

## 1. O que é e por quê

O Althius é um **Revenue OS** vendido como **SaaS mais serviço**: uma plataforma na nuvem em que empresas B2B operam o go-to-market com bots, e em que o Kauê opera junto com cada cliente. O Kauê define o ICP com o cliente e opera o tráfego pago (MLG). O time de vendas do cliente toca a prospecção ativa (SLG) dentro do app.

A tese: dentro do ICP existe o mercado total endereçável (TAM, por exemplo 50 mil empresas). Dentro dele, **sinais** públicos mostram quem está pronto para ser abordado agora (por exemplo, quem anuncia vaga de SDR ou BDR). Essas contas recebem prospecção ativa. O resto do TAM é alcançado por mídia paga e por presença orgânica (SEO e GEO).

Origem: o produto nasce de um fork do Althius (Apache-2.0, motor de bots persistentes) com o domínio e a interface do protótipo Althius (repositório `Kauedz/Althius`) por cima. O protótipo tem o modelo de domínio e o visual, mas o motor de agentes nunca ficou funcional. O Althius já tem o motor.

## 2. Metas, não-metas e anti-metas

**Metas**
- Cliente abre o app e vê contas quentes por sinais, com comitê de compra enriquecido e sequências prontas para aprovar.
- Todos os conectores prometidos funcionam de verdade, com apps OAuth do próprio Althius.
- Kauê opera vários clientes num só lugar.
- **[Chamada minha] Sucesso do primeiro cliente:** num workspace real, o time dele vê contas quentes geradas por sinais que ele mesmo ativou, com comitê enriquecido, aprova uma sequência e vê os envios saírem dentro dos tetos, tudo debitado em créditos que o Kauê enxerga. Sem isso de ponta a ponta, o projeto 2 não está pronto.

**Não-metas (por enquanto)**
- **App desktop e app mobile: não existirão** (decisão do Kauê em 2026-10-30). O acesso é pelo navegador, e conversar com os bots fora dele será por **Telegram e WhatsApp**, canais que o Althius já traz (configuração do operador e um endereço público para os webhooks).
- **[Chamada minha]** Aplicativo mobile e idiomas além do português do Brasil. O fork herda o app mobile e o catálogo de traduções do Althius; ficam fora do escopo das primeiras versões e não devem ser quebrados de propósito.
- Rodar sem Postgres ou com SQLite.
- Substituir o CRM do cliente. O Althius envia a conta ao CRM; não o substitui.

**Anti-metas (seria fracasso mesmo funcionando)**
- Mensagem sair para um prospect sem a sequência ter sido aprovada por um humano.
- Conta conectada (LinkedIn, WhatsApp) ser bloqueada por excesso de envio.
- Cliente gastar créditos que o Kauê não recebeu.
- Depender de um conector de terceiro sem alternativa ou sem controle do Kauê. O Composio é aceito por ele; os servidores da Cursor que o catálogo do Althius usa para Google Ads e Outlook não são.

## 3. Decisões

**[Decisão]**
- Decisor: o **Kauê decide sozinho** sobre este produto comercial (confirmado por ele). Decisões de outras pessoas registradas nos ADRs do protótipo Althius valem como histórico e especificação de comportamento, não como autoridade.
- Nome: **Althius** (por enquanto).
- Entrega: **nuvem**, multi-cliente. Licença = contrato e assentos por workspace; o Kauê abre o workspace depois de fechar o negócio. Sem contrato ou crédito, as ações pagas não rodam.
- Papéis: Kauê opera ICP e tráfego pago; o time do cliente usa contas e cadências com os próprios LinkedIn, WhatsApp e e-mail conectados.
- Sinais: o **cliente cria e ativa sinais sozinho**, com preço mostrado antes da ativação.
- Aprovação: a **sequência inteira** de uma pessoa é aprovada **uma vez** por um humano; depois os envios saem sozinhos dentro dos tetos diários de cada canal. Resposta do prospect pausa a sequência e devolve a conversa a uma pessoa.
- Cobrança: contrato mensal por faixa (assentos mais créditos mensais). Os créditos cobrem sinais, enriquecimento, envios e o **custo dos modelos de IA, embutido**. **Créditos acabaram, tudo para até a recarga.** Sem excedente automático. O Kauê vê o consumo por cliente.
- Licença da base: resolvida pelo Kauê e pelos advogados dele, incluindo a análise jurídica de LinkedIn, LGPD e termos dos fornecedores. Este documento não revisita o tema.
- Validação local: o ciclo inteiro precisa funcionar no PC do Kauê antes de qualquer VPS (ICP, sinais, contas, enriquecimento, sequência, envio de teste, resposta e análise), mantendo a estrutura do Althius (chat, agentes, grupos, espaços, catálogo de apps). Envios de validação vão para o próprio Kauê ou contatos de teste.
- Conectores: **Composio é aceito como base dos conectores, inclusive pago em produção** (decisão do Kauê em 2026-10-30; antes era só atalho de validação). Começa no plano gratuito com a chave de projeto do Kauê. Apps OAuth próprios (Meta, LinkedIn Ads, e opcionalmente Google) entram dentro do Composio como "app próprio", sem trocar de fornecedor. Isso reduz o projeto 3, mas não elimina as aprovações da Meta e do LinkedIn.
- Canais de prospecção pessoais (LinkedIn e WhatsApp pessoal) **não** passam pelo Composio: o LinkedIn dele só posta e lê perfil, e o WhatsApp dele é a API oficial de empresas. Esses canais precisam do adaptador direto do Unipile.
- **Unipile: conta única da plataforma, do Kauê, configurada no servidor**; sem tela no app para trocá-la. Os usuários conectam as próprias contas de canal dentro dela. Custo de 5 euros por conta de canal conectada, absorvido nas faixas dos contratos.
- **Catálogo de conectores curado:** só uma lista permitida do Composio aparece (89 aceitos mais acréscimos de SEO e GEO em confirmação), nada escondido além disso. WhatsApp (Unipile) e WhatsApp Business API (oficial) são entradas distintas. Detalhes em `2026-10-30-althius-conectores-proposta.md`.
- **Conectores futuros fora do Composio:** Bitrix24, Ploomes, Agendor, Pipefy, RD Station CRM e Snov.io, quando forem necessários.
- Ordem dos projetos: 1, 2, 3, 4, 5 abaixo. O projeto 3 (pedir aprovações dos apps de Google, Microsoft e Meta) começa **já**, em paralelo, porque leva semanas e não é código.

**[Chamada minha]**
- Manter o Althius como casca (chat dos bots, aprovações, rotinas, mobile) e portar as telas do Althius como módulos novos, em vez de trocar o app inteiro pelo front do Althius.
- Cada tipo de sinal é um **coletor** atrás de uma interface neutra (Apify, API da Receita Federal, biblioteca de anúncios da Meta, sites de vagas). É também o que o `AGENTS.md` do Althius exige para vendors.
- Dados do Althius saem do Supabase e passam para o Postgres e o worker do Althius; as Edge Functions viram jobs.
- **Unipile entra por adaptador direto, não pelo Composio.** A ferramenta do Unipile no Composio é uma só (`UNIPILE_LIST_ACCOUNTS`, que só lista contas) e o formulário pede DSN e token da **v1**, enquanto contas novas do Unipile são **v2** (host `api.unipile.com`, sem retrocompatibilidade, segundo a ADR 0015 do Althius). O Althius já tem adaptador para as duas versões, webhooks, contas remetentes e reconexão; isso é portado para o worker do Althius.
- Meta Ads entra como conector novo.

## 4. O fluxo do produto

1. **ICP** estruturado, um único registro por cliente (ramo, porte, faturamento, localização, produto). Preenchido no onboarding e editável com aprovação de um administrador.
2. **Catálogo de sinais**: 58 tipos em 18 famílias (externos, internos, originados) e 8 nichos com cargos sugeridos. Cada sinal vira um monitoramento; sinal disparado deixa a conta **quente por 30 dias**.
3. **Contas**: Kanban por estágio (Descoberta, Quente, Fit, Em abordagem, Respondeu, Reunião, No CRM, Descartada) e página da conta numa só rolagem (sinais, contatos, interações, sequência, comitê de compra, Receita Federal).
4. **Enriquecimento em cascata**: primeiro dados da Receita Federal da empresa (API aberta); depois de uma a três ou mais pessoas por conta, com LinkedIn, e-mail, telefone, Instagram e foto, via Apollo, Clay, Apify e Treg. Custos em créditos (no protótipo: 1 por pessoa, 2 por e-mail, 5 por telefone, 1 pela Receita).
5. **Comitê de compra**: decisor, influenciador e campeão sugeridos, aceitos ou descartados.
6. **Sequência** por pessoa (e-mail, LinkedIn, WhatsApp) com intervalos aleatórios, horário comercial e tetos por canal (protótipo: WhatsApp 25 contatos novos e 100 mensagens; LinkedIn 20 convites e 50 mensagens; e-mail 100). Envio pelo Unipile.
7. **Envio ao CRM** (HubSpot e outros) e **tráfego pago** (Google Ads, Meta Ads) para o restante do TAM.

## 5. Os cinco projetos, em ordem

1. **Fork, marca e multicliente mínimo.** Renomear para Althius, trocar tokens de cor, fonte e estilo dos bots, workspace por contrato com assentos e papéis, tela do Kauê para ver todos os clientes. Aqui se decide onde rodam os computadores dos bots em produção (ver seção 7).
2. **Motor de prospecção e cadências.** ICP, catálogo e coletores de sinais, contas e Kanban, enriquecimento em cascata, comitê, sequências, aprovação, envio pelo Unipile, créditos. É o maior projeto e provavelmente se divide em dois documentos.
3. **Apps OAuth próprios e aprovações** (Google, Microsoft, Meta). Trabalho do Kauê, não de código. O protótipo já decidiu a arquitetura: um cliente OAuth por workspace quando o app do cliente é exigido (ADR 0028 do Althius).
4. **Conectores de anúncios e agenda**: Google Ads, Meta Ads, Gmail, Outlook, calendário. Só quando as aprovações do projeto 3 saírem.
5. **MLG orgânico**: SEO, GEO, site, indexação e rastreamento.

## 6. O que existe hoje (verificado e não verificado)

**Verificado nesta sessão**
- Althius roda local: API, web e worker, com Postgres 16 nativo (184 migrations aplicadas), modelo `gpt-5.6-luna` via OpenAI Codex e computador do bot em `SANDBOX_PROVIDER=desktop` (só desenvolvimento, sem Docker). Um bot já renomeou uma pasta no PC do Kauê.
- Gmail e Outlook pelos servidores MCP do catálogo falham com "Precisa de um ID de cliente OAuth" (o provedor não aceita registro dinâmico). O Google Ads do catálogo aponta para `api.cursor.com`, e a tela mostra "Sign-in cancelled"; não investiguei a causa.
- **Gmail via Composio funciona de ponta a ponta no Althius local** (2026-10-30): conectado pelo catálogo, enviou e-mail, recebeu e leu o último e-mail. Exigiu uma **Project API key** do Composio (a chave de consumidor `ck_` da tela AI Clients é recusada com 401). Plano Hobby gratuito, com teto fixo; apps gerenciados pelo Composio têm 20 mil chamadas gratuitas por mês.
- **Catálogo do Composio (consultado com a chave do projeto):** com OAuth gerenciado: Google Ads (78 ferramentas), Outlook (310), Google Calendar, HubSpot, WhatsApp (58), Instagram, Facebook, LinkedIn (25), Google Analytics e Search Console. **Meta Ads (91 ferramentas) existe, mas sem OAuth gerenciado:** exige app ou token próprio da Meta. Apollo (72), Apify (184) e Clay (8, mais um MCP com OAuth dinâmico) entram por chave de API. **Unipile tem só 1 ferramenta no Composio**, insuficiente para sequências: precisa de adaptador direto. Nada disso foi testado além do Gmail.
- **Ferramentas reais por canal no Composio** (listadas pela API): WhatsApp 19 (API oficial de empresas: `send_message`, `send_template_message`, modelos; pede o **WABA ID**, o identificador da conta WhatsApp Business no Meta Business Suite); LinkedIn **4** (criar e apagar post, ler a empresa e o próprio perfil: sem mensagem nem convite); Instagram 16 (inclui `send_text_message` e listar conversas). Autenticação: Meta Ads por token (`bearer_token`) ou por app próprio (`client_id` e `client_secret`); LinkedIn Ads existe (`linkedin_ads`, OAuth, sem gerenciado); Google Ads com OAuth gerenciado.
- Demonstração do Althius rodando em `localhost:5180` com kanban, página da conta e catálogo de sinais.
- O código do Althius tem Edge Functions de descoberta, enriquecimento, cascata e execução de sinais, execução de sequências e foto de contato via Apify (Actor `harvestapi/linkedin-profile-scraper`).

- **Preço do Unipile (página oficial, lida em 2026-10-30):** 5 euros por conta conectada por mês, qualquer canal; mínimo de 49 euros por mês, que inclui até 10 contas; sem cobrança por mensagem ou requisição; 7 dias de teste sem cartão. Cobre LinkedIn, WhatsApp, Instagram, Telegram, Gmail, Outlook, IMAP e calendários, com autenticação hospedada (marca própria), webhooks, proteção de conta (rotação de proxy e controle de cota) e "Google CASA Tier 2 incluído". Consequência para o preço: o custo é por **conta de canal**, não por uso, então as faixas devem incluir um número de contas de canal por assento (um vendedor com LinkedIn, WhatsApp e e-mail são 3 contas, 15 euros por mês).

**Não verificado**
- Quantos dos 58 tipos de sinal coletam de verdade hoje. No workspace real o cliente só vê cards com coletor `available`; a Demonstração mostra tudo.
- Se alguma Edge Function do Althius funciona de ponta a ponta. Nada foi executado.
- Termos de uso e retenção do Actor de foto do LinkedIn (a própria issue do Althius marca como não lidos).
- Por que o Google Ads mostra "Sign-in cancelled".

## 7. Restrições e riscos

- **`AGENTS.md` do Althius** continua mandando: Postgres, vários processos concorrentes, vendors só em adaptadores opcionais, tokens de UI numa fonte única, migrations compatíveis com a versão anterior (colunas só somem em duas etapas). O fork fechado vai divergir do upstream; decidir cedo se acompanha o upstream ou congela.
- **Computador do bot em produção.** `SANDBOX_PROVIDER=desktop` é só de desenvolvimento e roda com as permissões do usuário do servidor. Para vários clientes na nuvem é preciso um provedor remoto (E2B ou similar) ou Kubernetes, ou provar que o Revenue OS não precisa de computador nos projetos 1 e 2 (a maior parte é conector por API). **Em aberto.**
- **Modelo de IA em produção.** Hoje o desenvolvimento usa o login pessoal do Kauê no OpenAI Codex. Isso não serve para um produto vendido a vários clientes: produção precisa de chave de API de um provedor (por exemplo OpenRouter, Anthropic ou OpenAI) configurada pela conexão genérica do Althius, com o custo embutido nos créditos.
- **Memória local.** Althius mais Althius mais um navegador deixam a máquina de desenvolvimento no limite; já houve crash do Node por falta de memória.
- **Aprovações de terceiros** (Google para escopos do Gmail, Meta para a API de anúncios) são o maior risco de prazo.
- **Bloqueio de contas conectadas** por excesso de envio: os tetos e o aquecimento do protótipo são requisito, não opcional.
- **Segurança:** OAuth, segredos e envio em nome do usuário são sensíveis; testes offline e determinísticos por padrão, como no Althius.

## 8. O que fica para quem for construir

- Escolha de bibliotecas e forma exata das interfaces dos coletores, desde que neutras e testadas offline.
- Estrutura de dados do ICP, dos sinais e das sequências, reaproveitando os ADRs do Althius como especificação de comportamento.
- Detalhes de UI dentro da referência do protótipo (kanban, página da conta, catálogo de sinais).

## 9. Em aberto (decidir antes do projeto indicado)

- Projeto 1: onde rodam os computadores dos bots em produção; hospedagem (Railway, VPS, outro); acompanhar ou congelar o upstream; qual provedor de modelo de IA em produção.
- Projeto 2: quais famílias de sinal entram na primeira versão; quais fornecedores de enriquecimento são obrigatórios no dia 1; faixas e preços dos contratos.
- Projeto 4: quais conectores de anúncios e de agenda entram na primeira versão.
