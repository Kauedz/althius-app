# Althius, fase 4: Contas e Kanban com dados reais — registro

Plano: `docs/superpowers/plans/2026-10-31-althius-fase4-contas-e-kanban.md`. Executado em 2026-10-31, junto com a fase 3b (barra com os bots em primeiro lugar, registro no fim de `…-fase3-registro.md`).

## O que ficou

- **Banco:** três tabelas por workspace, aditivas e com segurança por linha (`target_accounts`, `target_contacts`, `target_account_signals`, migração `20261108120000_target_accounts`). Os modelos do Prisma se chamam `TargetAccount`, `TargetContact` e `TargetAccountSignal`, porque `Account` já é a conta de login. Domínio único por workspace; e-mail único por conta.
- **Regras compartilhadas** em `packages/db/src/accounts.ts`: criar conta (domínio normalizado, repetir um domínio devolve a conta que já existe, inclusive em corrida), atualizar, criar contato (mesmo e-mail na conta devolve o existente) e anexar sinal. A API e as ferramentas dos bots usam as mesmas funções.
- **API** (`apps/api/src/routes/target-accounts.ts`): `accounts.list/create/update/move/subscribe` e `contacts.list/create`, sempre pelo workspace do ator. A lista devolve no máximo 500 contas.
- **Bots:** seis ferramentas, `account_list`, `account_create`, `account_update`, `contact_list`, `contact_add` e `signal_add` (as duas de listar são só leitura). `in_crm` não é atribuível por nenhuma delas. A ferramenta avisa a tela ao gravar.
- **Tela** (`apps/web/src/pages/accounts/`): abas Contas e Contatos (`?tab=contacts`), tabela ou Kanban (`?view=kanban`), busca, "New account" e "New contact", estados vazios. O Kanban move por arrastar ou pelo menu "Move to". Atualiza sozinho quando um bot grava.
- **Textos novos** (todos traduzidos no pt-BR, 0 faltando): Accounts, Contacts, Table, Kanban, Search accounts, Search, View, Company, Stage, Signals, Fit, Committee, Last signal, Name, Role, Channels, os oito estágios, Not a fit, Fit not evaluated, Hot (com contagem), Move to, New account, New contact, Website, Segment, Email, Phone, LinkedIn, Account, Create, Cancel, No accounts yet, No contacts yet, No accounts match, Clear search, Couldn't save. Try again., Couldn't load. Try again. São rótulos de dado ou de controle; as frases só aparecem quando a lista acaba ou algo falha.

## Rulings

- Nomes de arquivos `target-accounts` na API (para não confundir com as rotas de conta de login).
- Operações compartilhadas no `packages/db` em vez de dentro das ferramentas dos bots.
- `moveAccount` e `onMove` recebem `AssignableAccountStage`, tipo novo, que exclui `in_crm`.
- Ícone do LinkedIn é o `Link2` do lucide, porque esta versão não traz `Linkedin`.
- Escrevi `account-tools.ts` antes dos testes por engano; movi o arquivo, escrevi os testes, vi falharem e restaurei o mesmo arquivo.
- O `task-done` registrou a tarefa 2 com os tipos do `db` vermelhos; corrigi no commit seguinte.

## Verificado

- Contratos, banco (incluindo Postgres real: isolamento entre workspaces, domínio único, corrida, cascata), API (incluindo um teste HTTP de ponta a ponta com dois usuários), ferramentas dos bots (registro, leitura só, paginação, isolamento) e tela (hook, busca, peças, tabelas, Kanban, diálogos, página).
- Tipos limpos em contracts, db, adapters, api, worker e web; Biome limpo nos arquivos tocados.

## Não verificado

- Um bot de verdade usando as ferramentas com o modelo do Kauê: só os testes de ferramenta e de API cobrem isso.
- O envio ao CRM (HubSpot): a ferramenta `contact_list` permite a um bot ler o comitê, mas ninguém testou a conexão do HubSpot no app.
- O E2E da tela de Contas: não escrevi, porque não posso rodá-lo aqui.
- Arrastar com o mouse de verdade no navegador: os testes simulam os eventos.

## Pendências e minors adiados

- Testes de Windows que já falhavam: seis em `row-security.postgres.test.ts` (mensagens do Postgres em português contra regex em inglês), `router.test.ts` `export.bot` (symlink EPERM) e mais de cem de sandbox, home, pty e caminhos de plugin em `packages/adapters` e `packages/core`.
- A lista de contas carrega todos os sinais de cada conta para derivar "quente" e o último sinal; com milhares de sinais por conta isso precisa de agregação no banco.
- O nome da conta ainda não abre a página da conta (fase 5).
- Antes de subir como PR entra o spec E2E que abre `/app/contas` e captura tabela e Kanban.
- `pnpm dev` cria um banco próprio para a branch quando há migração nova; o banco compartilhado do `.env` também recebeu a migração quando a apliquei à mão.

## Verificação final (2026-10-31)

- Suíte inteira do web: 187 arquivos, 1743 testes, verde. Tipos limpos em contracts, db, adapters, api, worker e web; Biome limpo em todos os arquivos tocados.
- No navegador, com a API local rodando e a conta de teste, em tema claro: a tela abre vazia ("Nenhuma conta ainda"); "Nova conta" cria uma conta pela API (site com esquema e caminho aceito) e ela aparece na tabela; o Kanban mostra as oito colunas; mover pelo menu para Reunião grava e a contagem muda; a tabela rola na horizontal dentro do próprio quadro.
- **Não vi:** o tema escuro nesta tela, a largura de celular, o cadastro de contato pela tela, nem o aviso ao vivo de uma gravação feita por um bot (só os testes cobrem o fluxo ao vivo).
- A API local mostrou o erro "Master key test-b is not configured" em `spaces/list`: vem das credenciais de teste que criei antes na conta local (modelo de mentira), não das contas.
- `pnpm dev` subiu duas vezes com falha de `EBUSY` do OneDrive ao observar arquivos do `node_modules`; a terceira tentativa subiu. A pilha local atual usa um banco próprio da branch (`althius_main_…`), copiado do compartilhado.
