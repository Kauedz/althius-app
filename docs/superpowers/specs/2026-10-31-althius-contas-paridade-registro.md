# Althius: Contas e Contatos igual ao protótipo — registro

Plano: `docs/superpowers/plans/2026-10-31-althius-contas-paridade.md`. Executado em 2026-10-31.

## O que ficou

- **Filtros e ordenação:** menu Filtros (Fit, Segmento, Sinais, Contatos), chips removíveis, "Limpar filtros", ordenação por Prioridade, Último sinal e Contatos, e a contagem "N de M contas". Tudo mora no endereço (`?fit=`, `?segment=`, `?signal=`, `?contacts=`, `?order=`).
- **Tabela do protótipo:** colunas Empresa, Quente, Fit, Contatos (pilha de avatares e número), Último sinal e Segmento; cabeçalho fixo na rolagem vertical e primeira coluna fixa na horizontal. A coluna Estágio saiu da tabela; o estágio está no Kanban.
- **Exportar CSV** do recorte que a lista mostra, com cabeçalho fixo em inglês, aspas e quebras de linha escapadas e células que começam com `=`, `+`, `-` ou `@` neutralizadas com um apóstrofo.
- **Importar CSV, versão simples:** `accounts.import` (1 a 1000 linhas), colunas Empresa/Nome, Site/Domínio, Segmento e Fit em português ou inglês, separador vírgula ou ponto e vírgula, domínio repetido conta como já existente, linha ruim é recusada com o motivo. O serviço está em `packages/db/src/accounts-import.ts`.
- **Arquivar e restaurar:** coluna `archivedAt` (migração aditiva `20261109120000_target_account_archive`), rotas `accounts.archive` e `accounts.restore`, botão "Arquivado" para alternar a vista, ícone de arquivar por linha e de restaurar na vista de arquivadas. Conta arquivada some da lista, do Kanban, da busca e do `account_list` dos bots; os contatos dela saem da lista geral e continuam acessíveis pela conta.
- **Aba Contatos:** busca (nome, cargo, empresa) e ordenação por nome, empresa e cargo.
- **Textos novos:** todos com tradução pt-BR (0 faltando).

## Rulings

- Cabeçalho do CSV exportado em inglês fixo; o importador aceita português e inglês.
- Arquivar é um ícone por linha, não um menu de linha; o Kanban não tem controle de arquivar.
- Os testes de contrato de `ImportAccountsInput` e do módulo de contatos foram escritos junto do código, sem vê-los falhar antes; o resto foi vermelho antes de verde.
- A migração foi aplicada ao banco compartilhado do `.env` e ao banco da branch que o `pnpm dev` usa.
- Nenhuma suíte inteira de banco foi rodada: só os arquivos novos de Postgres (`accounts-import` e `accounts-archive`), depois do incidente das chaves.

## Verificado

- Suíte do web (187 arquivos antes; agora 234 arquivos com os pacotes tocados, 2936 testes) verde; tipos limpos em contracts, db, adapters, api, worker e web; Biome limpo nos arquivos tocados.
- No navegador, com a API local e a conta de teste: a tela com Importar CSV, Exportar CSV, Filtros, Arquivado e a ordenação; arquivar uma conta pelo ícone (a lista ficou vazia), abrir "Arquivado", restaurar, e a conta voltou à lista.

## Não verificado

- Importar um arquivo de verdade pelo navegador (só o diálogo e o parser em teste, e o serviço no Postgres).
- Exportar o arquivo pelo navegador (só o conteúdo, em teste).
- Filtros e ordenação com muitas contas, tema escuro e largura de celular nesta tela.
- O botão "Arquivado" usa a tradução existente "Arquivado" (singular, de conversas arquivadas), não "Arquivadas".

## Fora, e a dependência

- Coluna "Último contato": depende das interações da página da conta (fase 5).
- "Criar Sequências" em lote: depende das sequências.
- Aba Descobertas: depende do motor de busca.
- Fluxo completo de importação do protótipo (mapeamento de colunas, prévia, decisões por contato).
