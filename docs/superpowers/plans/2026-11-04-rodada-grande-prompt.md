# Rodada grande do Althius: prompt de execução

> Como usar: este documento é o prompt. As decisões da seção 3 já foram tomadas. Eu trabalho um bloco por vez: **investigo, mostro um relatório curto, você aprova, e só então construo**. Nada é enviado ao GitHub sem você pedir.

## 1. Objetivo

Deixar o Althius pronto para ser operado como **serviço de receita**: o Kauê opera a receita de empresas clientes junto com o time de vendas delas, e o app precisa ser bonito, coerente com "Revenue OS", sem sobras do produto de origem (Althius), com créditos e acesso bem definidos, e com uma **documentação dentro do app**.

## 2. Estado de partida (verificado no código)

- Fork privado `Kauedz/althius-app`; `main` já no GitHub. Matrix local (Synapse + pontes mautrix de WhatsApp e LinkedIn) instalado por `pnpm matrix:setup`; e-mail pelo Gmail do Composio; envio avulso e sequências com cartão de aprovação; bots com a identidade de especialista em receita e a skill "Go-to-market".
- Skills embutidas hoje: "Interrogate" e "Go-to-market"; o catálogo de plugins/skills instaláveis vem de fora (marketplace), com itens que não têm relação com receita.
- "Althius" aparece em **2.358 arquivos e 11.162 lugares**: nomes de pacote (`@althius/*`), variáveis de ambiente, nomes de banco (`althius_*`), imagens Docker, textos de tela, testes e e2e. Renomear tudo de uma vez é o item de maior risco.
- Cobrança já existe em `apps/api/src/billing*.ts` (checkout, webhook, planos, BYOK), mais consentimento de IA em `ai-consent.ts`.
- Provedores de memória: Honcho, Supermemory, Serenity (`apps/web/src/pages/memory-providers`). "Cofre" aparece como "Save to Vault" ao salvar logins.

## 3. Decisões tomadas pelo Kauê (2026-11-04)

1. **Usuários e workspaces.** Vários usuários dentro do mesmo workspace. **O Kauê não vê os workspaces dos clientes**: só entra em um se for convidado, como qualquer usuário (modelo de ChatGPT: ninguém lê a conversa de ninguém). Não existe "modo operador" com acesso geral. Pensando no futuro SaaS: o isolamento entre workspaces é regra de produto e de segurança, com teste.
2. **Créditos.** Um **saldo geral por workspace**, usado por todos os usuários dele. Dois medidores separados: *uso de IA* (como está) e *créditos da plataforma*. A **quantidade ideal de créditos precisa ser calculada** (bloco 6): custo real por evento (IA, enriquecimento, verificação de e-mail, envio, busca de CNPJ) mais a margem.
3. **Login.** **Cadastro público fechado (0%)**: o fluxo é fechar contrato, criar o workspace e **adicionar as pessoas por convite**.
4. **Cobrança.** Por enquanto **por fora, em contrato**, antes de tudo. O app mede o consumo e o saldo, mas não cobra sozinho agora. O código de cobrança existente (`billing*`) fica sem uso ativo, e nada dele é removido.
5. **Projeto de origem.** O Kauê **não receberá atualizações** do projeto de origem e tem a autorização do dono para editar tudo e vender. Isso libera o rename completo de "Althius" para "Althius", inclusive nomes de pacote. **Licenças e avisos do projeto de origem não precisam ser mantidos**: o Kauê conversou com o dono e com o advogado, e está tudo encaminhado e documentado por eles. Portanto não se cria `NOTICE`, e na etapa de identidade (bloco 1) removem-se o `LICENSE` do projeto de origem e as menções de autoria dele, **num commit só e separado**, para ser fácil de revisar ou desfazer. O documento de autorização fica guardado pelo Kauê, **fora do repositório**.
6. **"JEV".** Um **modelo de linguagem que responde muito rápido**. Entrega do bloco 7: comparar alternativas **open source** equivalentes (velocidade, qualidade em português, memória exigida, como plugar no app atrás da interface neutra de modelos) e recomendar.
7. **Personagem principal.** Chama-se **Orb** e é o **astronauta** que já existe. Nasce com o workspace, é o bot padrão, e **não pode ser excluído nem arquivado**.
8. **Conectores novos.** Pesquisar a **documentação de cada um** (**Treg.to** — o Kauê corrigiu o nome: não é "Trag.to" —, Kipflow, Driva.io, Receita.ws, RD Station CRM, Tomba). **Quem conecta as chaves é o próprio usuário**, na tela de integrações. **Exceção: RD Station CRM** deve funcionar como os conectores de hoje do Composio, só com **login** (OAuth), sem colar chave.

## 4. Regras de trabalho (valem para todos os blocos)

- Português do Brasil em toda a conversa e nos textos de tela (fonte em inglês, traduzidos em pt-BR com `intl:extract`/`compile`; nenhum texto em branco).
- `AGENTS.md` manda: **copy mínima** (nada de texto que repete a tela; revelar só quando for relevante), cores só por tokens, banco só com migração aditiva (remoção só com `-- deferred`), testes determinísticos e offline, segurança em primeiro lugar.
- **Investigar → relatório → aprovação → construir.** Em cada bloco eu entrego primeiro: o que existe hoje, o que proponho (manter/remover/adicionar), custo e risco. Só construo depois do seu "pode".
- TDD: teste vermelho primeiro, depois o código; verificação com `tsc --noEmit`, testes das áreas tocadas e Biome. Nada de "funciona" sem evidência.
- Commits só com caminhos explícitos; **sem push sem você pedir**; antes de qualquer push, varredura por telefone, e-mail, caminho local e token.
- Nunca rodar suítes de Postgres contra o banco do `.env`; nunca subir a API à mão; sem subagentes; sem segredos no chat.
- O PC tem pouca memória livre: um check pesado por vez, e avisar antes de reiniciar o `pnpm dev` ou o Docker.
- Tudo que for decidido entra na **documentação do app** (bloco 9), na mesma rodada.

## 5. Blocos, na ordem, com o que "pronto" quer dizer

### Bloco 0: Preparação
Inventário e linha de base: testes verdes nas áreas que serão tocadas, lista dos arquivos por bloco para não esbarrar com o outro agente (avatares/planetas), branch de trabalho se você preferir.

### Bloco 1: Identidade (nome e personagem principal)
- Pronto quando: nenhum texto visível com "Althius" (web, mobile, e-mails, títulos, ícones, desktop); personagem principal com o nome escolhido, nascendo com o workspace, **sem opção de excluir/arquivar** (servidor recusa, tela não mostra o botão), padrão em toda conversa nova.
- Rename interno em etapas pequenas com a suíte verde a cada etapa; compat de variáveis de ambiente antigas; relatório com o que ficou de fora de propósito.

### Bloco 2: Interface
1. **Logos reais dos conectores** em todo lugar (composer, catálogo, lista de conectados): logotipo oficial quando existir, favicon do domínio como segundo recurso, iniciais como último; tamanho, alinhamento e contraste iguais em tema claro e escuro.
2. **Progresso do bot**: enquanto trabalha, mostrar só "Trabalhando…". Nunca nomes de ferramenta, de provedor (Composio, etc.) nem detalhes técnicos na conversa. Detalhes só em um painel de atividade recolhido, se existir.
3. **Fotos do LinkedIn** ao lado de cada contato (lista de contatos e dentro de contas), com o mesmo tratamento das logos de empresa; iniciais quando não há foto.
4. **Foto de perfil e nome do usuário**: subir foto, trocar nome; aparece no menu e nos registros.
5. **Nota de quentura**: nunca "frio/quente" em texto; uma nota de 1 a 3 com **explicação curta ao passar o mouse** (por quê). A explicação vem dos sinais reais da conta (e deve ser verificável, sem inventar).
6. **Documentação dentro do app**: abre num painel/janela completa dentro do app (não em outra página), com busca; conteúdo no bloco 9.

### Bloco 3: Habilidades (skills)
- Auditoria do catálogo atual: para cada item, **o que é, para que serve, se faz sentido para receita**, e a decisão (manter, remover, adicionar). Tabela entregue antes de mexer. Exemplo: o que é "Grok Voice" e por que está ali.
- Só ficam os itens coerentes com Revenue OS; o catálogo para de listar o resto.
- Novas skills de receita (propostas para aprovar): prospecção e pesquisa de conta, qualificação (BANT/GPCTBA), mapeamento de comitê, redação de cadência por canal, tratamento de objeção, follow-up, higiene de CRM, relatório de pipeline.
- Estudo: **catálogo de skills externo e vendável** (parceiros publicam, o cliente instala/compra), estilo "bots mais inteligentes" de plataformas parecidas. Entrega: desenho (formato, revisão de segurança, preço, instalação por workspace), sem construir ainda.

### Bloco 4: Conectores novos e dados de contato
- Trag.to, Kiplow, Driva.io, Receita.ws, RD Station CRM e Tomba (verificação e coleta de e-mail). Para cada um: existe no catálogo do Composio? Se não, adaptador próprio atrás da interface neutra do projeto, carregado só quando configurado. Teste offline com servidor falso.
- Receita.ws como segunda fonte de CNPJ (hoje é BrasilAPI); Tomba na verificação do e-mail do contato, com o resultado visível no contato.

### Bloco 5: Memória, cofre e persistência
- Relatório sobre como funcionam hoje: provedores de memória (Honcho, Supermemory, Serenity), memória padrão, o cofre de logins, o que cada um guarda e onde. Proposta de lógica única para o app e do que mostrar ao usuário.
- **Garantia de não perder contexto**: o que acontece com dados e memória de quem some por 2 meses; retenção, exportação e restauração; backup do banco. Teste: "volta depois de meses e tudo está lá".

### Bloco 6: Modelo de negócio (desenho antes de código)
Documento único com: usuários e workspaces (decisão 1), login por convite (3), créditos (2: unidades, preços, franquia, recarga, o que acontece ao acabar), cobrança por fora em contrato (o app mede consumo e saldo, sem cobrar sozinho), isolamento total entre workspaces (ninguém, nem o Kauê, vê um workspace sem convite), cálculo do saldo ideal de créditos por workspace, e o que o cliente vê. Só depois de aprovado entra no código, em migrações aditivas.

### Bloco 7: Rotinas, sinais e automação
- Como funcionam os **gatilhos de rotina** hoje (quais existem, como disparam, limites).
- **Sinais programados e atualização de contas**: confirmar se já rodam sozinhos; se não, desenhar (agenda, janela, custo em créditos, falha segura). Revisão dos sinais fica para depois, como você disse.
- "JEV": conforme decisão 5.

### Bloco 8: Notas de produto
Registrar o que sobrou e o que ficou de fora de propósito.

### Bloco 9: Documentação do Althius (dentro do app)
Escrita **depois** dos blocos 1 a 7, para refletir o que existe de verdade. Pesquiso o app para listar o que ele faz hoje (módulos, bots, conectores, sequências, canais, aprovações, memória, cofre, créditos, usuários, rotinas, sinais). Seções: começar, contas e contatos, sinais, sequências e canais, bots e skills, conectores, memória e cofre, créditos e planos, usuários e acesso, rotinas, segurança e riscos dos canais, perguntas comuns. Em português, com a busca e navegação dentro do app.

## 6. Ordem e dependências

1 (identidade) e 2 (interface) podem andar em paralelo com a investigação dos blocos 3, 5 e 6. O rename interno (bloco 1) fica por último dentro dele, para não atrapalhar os outros. 6 (negócio) decide 5 e parte do 7. 9 (documentação) fecha tudo.

## 7. Riscos

- Rename em massa quebrando import, env ou banco: mitigação em etapas com suíte verde, aliases e sem tocar em nomes de banco.
- Memória do PC: tipos e testes pesados falham por falta de memória; rodar um por vez.
- Conflito com o outro agente nos avatares: não editar `celestial-bodies`, `celestial-body*` e `logo-avatar*` sem avisar.
- Dados pessoais em testes e commits: números e e-mails sempre falsos.

## 8. Entrega de cada bloco

Resumo curto do que mudou, evidência (testes e tipos), o que não foi verificado, e a pergunta única que precisa da sua resposta para seguir.

## 9. Relatório da pesquisa dos conectores (bloco 4, 2026-11-04)

Pesquisa na web e no catálogo do Composio (consulta com a chave do `.env`, sem exibi-la). Onde não achei documentação pública, digo; nada foi inventado.

| Conector | O que encontrei | Acesso do usuário | Caminho no app |
|---|---|---|---|
| **RD Station CRM** | API v2 oficial em `developers.rdstation.com` (OAuth2, `https://api.rd.services/oauth2/`, token de 2 h com `refresh_token` que muda a cada renovação, 120 requisições por minuto, só HTTPS). O Composio só tem `rd_station_marketing` (outro produto), **não o CRM**. | Login (OAuth2). Exige **um aplicativo do Althius registrado na RD Station App Store** (`client_id` e `client_secret` da plataforma); cada usuário só faz login. | Integração própria com OAuth2 no app, atrás da interface neutra, como o login do Composio. Pendência do Kauê: registrar o aplicativo na App Store do RD. |
| **Receita.ws** | Documentação em `receitaws.com.br/api`; token do plano comercial vem do painel deles; erros documentados ("CNPJ inválido", "rejeitado pela Receita"). | Chave de API colada pelo próprio usuário. | Adaptador próprio; segunda fonte de CNPJ ao lado da BrasilAPI. |
| **Tomba** | Existe no catálogo do Composio (`tomba`, chave de API). Documentação oficial em `developer.tomba.io`: busca de e-mail por domínio e nome, verificação de entregabilidade, par chave/segredo (`ta_…` e `ts_…`). | Chave de API (e segredo) colada pelo usuário. | Pelo Composio, sem código novo de conexão; só o uso na tela (verificar e-mail do contato). |
| **Kipflow** (o "Kiplow" é provavelmente este: `kipflow.io`, "infraestrutura de dados brasileiros", enriquecimento de CRM com porte e decisores, integra com n8n) | **Não achei documentação pública de API.** | A definir. | Preciso do link da documentação ou do contato deles. |
| **Driva.io** | Plataforma brasileira de inteligência de mercado B2B; o site cita APIs simples para CRM/ERP e ferramentas MCP (busca de empresas por filtro). **Sem documentação pública de API achada.** | A definir (provavelmente chave de API). | Preciso do link da documentação; a oferta de MCP deles pode servir de caminho. |
| **Trag.to** | **Nada encontrado**, nem produto nem documentação. | A definir. | Preciso do link ou do nome correto. |

Conclusão: Receita.ws, Tomba e RD Station CRM já podem ser planejados. Kipflow, Driva e Trag.to dependem de o Kauê passar o link da documentação ou o contato de quem fornece a API (provavelmente é preciso pedir ao comercial deles).

### Achado: Treg.to (corrige a linha "Trag.to" do relatório acima)

`treg.to` é um **registro unificado de APIs para agentes**: 4.100+ endpoints de dezenas de provedores atrás de uma chave só, cobrança **pré-paga por chamada** (o preço de cada endpoint é conhecido), API REST (`/call/<endpoint>` com token), servidor MCP em `https://treg.to/mcp` e `/llms.txt` que ensina o protocolo. Ele mostra provedores lado a lado com taxa de sucesso, velocidade e preço, e deixa a escolha com quem chama.

Serve ao Althius em vários pontos, com dados do catálogo consultado hoje:
- **Foto do LinkedIn** do contato: `enrichlayer.person.profile-picture` (grátis, devolve a URL da foto a partir do endereço do perfil; limite de 2 requisições por minuto na chave gratuita).
- **Verificação de e-mail**: `people.email.verify` roteado entre 17 provedores (de US$ 0,00025 a US$ 0,004 por chamada).
- **Enriquecimento de empresa e de pessoa**: `companies.enrich` (31 provedores) e `people.enrich` (28), inclusive pelos endpoints da **Tomba** (US$ 0,0089 por chamada), e perfil do LinkedIn (`linkedin.user.profile`).
- **Não tem** Driva nem Kipflow.
- Os preços por chamada alimentam direto o **cálculo dos créditos** (bloco 6).

Como conectar (pelo princípio de que o usuário conecta a própria chave): conector "Treg" com a chave do usuário em Integrações, atrás da interface neutra, carregado só quando configurado, com teste offline. Aqui a sessão da Treg está expirada, então só consegui **ler o catálogo**; chamadas de verdade exigem a chave, que o Kauê coloca no `.env`/tela, nunca no chat.
