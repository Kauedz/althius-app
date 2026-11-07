# Althius: Enviar ao CRM, Buscar sinais, Sequências, Aprovações e Sinais — registro

Plano: `docs/superpowers/plans/2026-10-31-althius-crm-sinais-aprovacoes-sequencias.md`. Executado em 2026-10-31. Sem push.

## O que ficou

- **Enviar ao CRM:** na página da conta, "Enviar ao CRM" abre a confirmação com duas saídas. "Pedir ao bot" manda a ele, por `threads.send`, o pacote (empresa, site, segmento, contatos, sinais) e a instrução de usar as ferramentas de CRM que ele tem conectadas (Composio) e, no fim, chamar `account_mark_in_crm`. "Marcar como no CRM" faz o mesmo à mão, com nome do CRM e link opcional (`accounts.markInCrm`). Colunas `crmName`, `crmUrl`, `sentToCrmAt` (migração `20261113120000`); a data do primeiro envio não muda se o nome ou o link forem corrigidos depois. A conta enviada mostra "Enviada ao {CRM}" com o link. Estágio `in_crm` continua fora de `move` e `update`: só esse caminho o define.
- **Buscar sinais novos:** botão na conta que pede ao bot para procurar sinais com os monitores que ele tem e registrar com `signal_add`.
- **Sequências (servidor):** tabelas `target_sequences` e `target_sequence_steps` (migração `20261114120000`, segurança por linha), rotas `sequences.list|create|approve|reject|pause|resume|end`, ferramentas `sequence_propose` e `sequence_list`. Estados: proposta, ativa, pausada, encerrada. Uma conta tem no máximo uma sequência viva. Só uma pessoa aprova (nenhuma ferramenta de bot chega ao `approve`), só de conta não arquivada. Arquivar a conta pausa as sequências ativas (`pauseReason = account_archived`) e restaurar não as retoma.
- **Sequências (telas):** módulo Sequências com todas, as propostas primeiro; seção "Sequência" na página da conta; botão "Propor uma sequência" que pede ao bot o rascunho. O cartão mostra os passos (canal, D+n dias úteis, assunto e mensagem) e as ações do estado.
- **Aprovações:** virou página (`/app/aprovacoes`) com a fila das sequências propostas (Aprovar e Recusar). As regras de confirmação das ferramentas continuam em Configurações; o módulo deixou de marcar essa seção como "Aprovações".
- **Sinais:** página com "Meus sinais" (rotinas dos bots cujo nome começa com "Signal · ", com Pausar e Retomar) e o catálogo de `@althius/core/signal-catalog` por família, com filtro de nicho. "Monitorar" cria uma rotina agendada (todo dia útil às 9h ou toda segunda) com a instrução de percorrer as contas e registrar com `signal_add`. "Descrever um sinal" leva à conversa com o primeiro bot.
- **Textos novos:** todos com tradução pt-BR (0 faltando).

## Rulings

- O pedido ao bot sai como mensagem do usuário na conversa dele, escrito com Lingui; o bot responde na língua do usuário.
- Quem manda a mensagem é o primeiro bot da lista, ou o escolhido quando há mais de um (só na confirmação do CRM).
- Sequências nascem sempre propostas, inclusive as criadas por pessoa pela API. Não há edição de passos: recusar e pedir de novo ao bot.
- As listas de sequências e de aprovações se atualizam por consulta a cada 10 s, não pelo fluxo ao vivo das contas.
- "Meus sinais" reconhece monitor pelo prefixo do nome da rotina (`Signal · `), sem coluna nova; um monitor do catálogo já criado aparece como "Monitorando".
- O catálogo de sinais é conteúdo em português; não passa pelo Lingui.
- A tradução de cada tarefa foi feita no fim do bloco, não em cada commit.
- Testes de banco: só arquivos novos de Postgres (`sequences`, com o `.env` carregado à mão); os mesmos três do bloco anterior ficaram como estavam.

## Verificado

- Testes de API, adaptadores, contratos e web dos arquivos novos e dos vizinhos verdes (web do bloco: 328 no último lote); tipos limpos em contracts, db, adapters, api, core e web; Biome limpo nos arquivos tocados; Postgres de sequências verde (isolamento por espaço, uma viva por conta, aprovar uma vez, cascata).
- A pilha local subiu com as migrações aplicadas ao banco da branch e ao compartilhado.
- No navegador, com a conta de teste: uma sequência criada pela API apareceu em Sequências e em Aprovações (com a atualização de 10 s), foi aprovada na fila e a fila ficou vazia; na conta, a seção Sequência mostrou "Ativo" com Pausar e Encerrar, e o botão "Propor uma sequência" sumiu; "Enviar ao CRM" abriu a confirmação e "Marcar como no CRM" terminou em "Enviada ao HubSpot"; a página de Sinais mostrou Meus sinais e o catálogo com o filtro de nicho; a seção Receita Federal mostrou os dados reais de um CNPJ público (a consulta passou pela BrasilAPI com o `User-Agent`).
- Os jobs 2 e 3 do Antigravity (e-mails e chaves `althius:` do navegador, nome do arquivo de exportação e erros do bridge) foram revisados: 366 testes verdes, tipos limpos em auth, api e web, e commitados em separado.

## Não verificado

- "Pedir ao bot" e "Buscar sinais novos" não foram clicados: mandariam uma mensagem real ao bot e gastariam créditos. Só o pedido montado foi testado.
- "Monitorar" um sinal do catálogo não foi clicado no navegador: criar uma rotina agendada é regra permanente e o sistema pediu a decisão do Kauê.
- O envio real ao CRM pelo bot: depende de um conector de CRM ligado no Composio.
- A rotina de sinais rodando de verdade, e o bot propondo uma sequência com `sequence_propose` numa conversa real.
- Celular e tema escuro nas páginas novas.

## Fora, e a dependência

- **Envio das sequências:** não há executor. Um passo não vence nem sai: falta o remetente (Unipile, com as credenciais do Kauê) e a regra de "resposta pausa", que só está nas decisões, sem código.
- **Edição de passos, criação manual e criação em lote** de sequências; participantes e janelas de horário do protótipo.
- **Aprovações de ação das ferramentas** na fila central (hoje ficam na conversa de cada bot).
- **Ordenação por "Último contato"** da tabela de contas.
- **Sinais:** custo em créditos, cascatas, briefing, descobertas e monitoramentos internos do protótipo.
