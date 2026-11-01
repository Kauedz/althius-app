# Althius: executor de sequências até o ponto sem Unipile — registro

Plano: `docs/superpowers/plans/2026-10-31-althius-executor-de-sequencias.md`. Executado em 2026-10-31 e 2026-11-01. Sem push.

## O que ficou

- **Resposta pausa, reunião encerra:** `createInteraction` é o ponto único. Um `email_received` pausa a sequência ativa da conta (`pauseReason = replied`), e quem retoma é a pessoa; um `meeting` encerra a que ainda está viva, ativa ou pausada (`endedBy = meeting`). Só a da própria conta e do próprio espaço, e só quando a interação foi aceita (conta arquivada ou contato errado não mexem na sequência). O cartão diz "O contato respondeu" e "Reunião marcada".
- **Passos que vencem:** `addBusinessDays` (segunda a sexta; começo no fim de semana conta como o próximo dia útil) e `nextStepOf` em `packages/contracts/src/sequences.ts`. O DTO ganhou `nextStep { order, dueAt }`, só para sequência ativa e aprovada: o primeiro passo vence na aprovação mais a espera; os seguintes, a espera depois do último enviado. O cartão mostra "Próximo: {passo} · {data}".
- **Editar a proposta:** `sequences.update` troca o nome e todos os passos de uma vez, só numa proposta e de conta não arquivada, com os contatos checados contra a conta. A escrita é uma só (`deleteMany` e `create` aninhados, com o filtro `status: proposed` na própria escrita, então aprovar no meio faz a edição falhar em vez de passar). O cartão tem "Editar" nas Sequências, nas Aprovações e na conta: título, assunto (só e-mail), mensagem, dias úteis e "Remover passo" (nunca o último).
- **Despacho:** `dispatchDueSteps` em `packages/adapters/src/sequence-dispatch.ts`, com a interface `SequenceSender`. Sem remetente não consulta nem envia nada. Com remetente: um passo por sequência ativa por rodada, de conta não arquivada; o passo é tomado (`pending` para `sent`) antes do envio e devolvido se o envio falhar, então sai no máximo uma vez; passo sem contato, ou contato sem o endereço do canal, fica parado; ao enviar o último passo a sequência termina (`endedBy = completed`).
- **Textos novos:** todos com tradução pt-BR (0 faltando).

## Rulings

- O despacho recebe um cliente do banco que enxerga todos os espaços (o do worker); ele não é ligado a nenhum agendador, porque ainda não há remetente. O Unipile entra implementando `SequenceSender` e chamando `dispatchDueSteps` num job do worker.
- Prefiro "no máximo uma vez" a "pelo menos uma": se o processo cair entre tomar o passo e enviar, o passo fica como enviado sem ter saído.
- Sem janela de horário, limite diário nem fuso: o vencimento é por dia útil em UTC. O protótipo tem tudo isso; fica para quando houver remetente.
- "Reunião marcada" encerra a sequência, não só a pausa: o protótipo tinha o estado "reunião".
- Editar não adiciona passo nem reordena: só muda, remove e renomeia.
- Os testes de Postgres foram só no arquivo de sequências (nele entrou a edição, que provou o `deleteMany` mais `create` sem violar a ordem única).

## Verificado

- Testes de contratos, db, API, adaptadores e web dos arquivos tocados verdes; tipos limpos em contracts, db, adapters, api e web; Postgres de sequências verde (5 testes, incluindo a edição).
- No navegador, com a conta de teste: a sequência ativa mostrou "Próximo: Primeiro contato" e, depois de registrar um e-mail recebido pela API, passou a "Pausado · O contato respondeu" com Retomar e Encerrar; uma proposta nova abriu o editor nas Aprovações, o título editado foi salvo e voltou ao cartão.

## Não verificado

- O despacho com um remetente de verdade: só com um remetente falso em teste.
- Reunião encerrando a sequência no navegador (coberto em teste).
- Celular e tema escuro nas telas de sequência.

## Fora, e a dependência

- **Unipile:** o remetente de verdade e o job do worker que chama `dispatchDueSteps`, com as credenciais do Kauê.
- **Janelas de horário, limite diário, fuso e dias úteis configuráveis.**
- **Adicionar e reordenar passos; criar sequência à mão e em lote.**
- **Aprovações de ação das ferramentas** na fila central; ordenação por "Último contato" da tabela de contas.
