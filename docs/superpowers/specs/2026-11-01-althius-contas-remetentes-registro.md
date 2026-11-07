# Althius: contas remetentes (Unipile) — registro

Plano: `docs/superpowers/plans/2026-11-01-althius-contas-remetentes.md`. Executado em 2026-11-01 e 2026-11-02. Sem push, sem conta Unipile criada, sem chave em lugar nenhum.

## O que ficou

- **Tabela** `sender_accounts` (`SenderAccount`): uma linha por pessoa e canal (e-mail, WhatsApp, LinkedIn), com estado `pending`, `connected` ou `attention`, o id da conta na Unipile e o id da tentativa de conexão. Migração só aditiva (`20261115120000_sender_accounts`), com as duas políticas de linha (`_system` e `_tenant`) e registrada em `ROW_SECURITY_MODELS`.
- **Banco** (`packages/db/src/sender-accounts.ts`): iniciar tentativa, concluir tentativa, aplicar estado, achar a conta de uma pessoa para um canal (`senderAccountFor`, o `accountFor` real do remetente), listar, remover e conciliar com a lista da Unipile. Perder a conta pausa com `pauseReason: "sender_lost"` as sequências ativas da pessoa que ainda têm passo pendente naquele canal.
- **Credenciais da Unipile** (`packages/adapters/src/unipile/settings.ts`): chave de API e segredo do webhook guardados cifrados pelo `SecretStore` no ponto de configuração de conexões que o app já tinha (`integration_provider_configs`, id `unipile`). Nenhuma variável de ambiente nova. Salvar confere a chave listando as contas; a mensagem de erro é nossa, a do provedor nunca chega à pessoa. Só administradores salvam (`ALTHIUS_ADMIN_EMAILS`, variável que já existia), e a chave nunca volta para a tela.
- **Rotas** (`apps/api/src/routes/sender-accounts.ts`): `senderAccounts.list/connect/refresh/disconnect` e `unipileSetup.get/save`. Conectar cria a tentativa e pede à Unipile um link hospedado que vale 1 hora e volta para `/app/sequencias`; reconectar reaproveita a conta com atenção. Desconectar chama a Unipile primeiro; se ela falha, a linha local fica e dá para tentar de novo.
- **Webhook** (`apps/api/src/unipile-webhook.ts`, `POST /api/v1/unipile/webhook`): corpo limitado a 512 KB, assinatura `unipile-signature` conferida com o segredo salvo antes de ler o evento (sem credenciais salvas, toda entrega é recusada). Conexão pronta conclui a tentativa pelo `state`; estado da conta vira conectada ou precisa de atenção.
- **Tela** (`apps/web/src/pages/sequences/sender-accounts.tsx`, no alto de Sequências): as três contas com o estado, Conectar (sai para a página da Unipile), Reconectar quando precisa de atenção e Desconectar. O administrador, enquanto faltam credenciais, vê o endereço do webhook e os dois campos; os demais veem um aviso curto. Com conta aguardando a Unipile, a lista pergunta de novo a cada 5 segundos, e cada pergunta também concilia no servidor. O cartão da sequência diz "A conta remetente precisa de atenção" quando a pausa veio de `sender_lost`, e Retomar continua permitido.

## Decisões

- A tentativa é identificada por um UUID que vai no `state` do link e volta no webhook; um evento de tentativa desconhecida responde 200 com resultado `ignored`, não é erro.
- A conciliação por `refresh` existe porque a Unipile não alcança uma instalação local: ela só reivindica uma conta quando nada é ambíguo: exatamente uma tentativa esperando aquele canal em toda a instalação e exatamente uma conta nova (criada depois da tentativa, com folga de 1 minuto de relógio) dos provedores do canal que nenhuma linha já tem. Roda com o cliente que enxerga todos os espaços, porque "só uma espera" é uma pergunta sobre a instalação inteira. Em produção o webhook é o caminho de verdade.
- O texto da tela é o mínimo: nenhum parágrafo explicando a interface. O endereço do webhook só aparece para quem pode configurar e só enquanto falta configurar.

## Texto novo da interface

"Sender accounts", "Connected", "Needs attention", "Waiting for Unipile", "Reconnect", "Disconnect", "API key", "Webhook secret", "Unipile calls this address: {webhookUrl}", "An admin needs to set up Unipile first", "The sender account needs attention". Todos com pt-BR preenchido; "Connect", "Save" e "Couldn't do it. Try again." já existiam.

## Verificado

- Banco: 18 testes unitários e 5 em Postgres real (`sender-accounts.postgres.test.ts`, rodado só esse arquivo contra o banco do `.env`).
- API: 15 testes (rotas, webhook com assinatura, limite de corpo, administrador, falha da Unipile ao desconectar).
- Web: testes do painel, do cartão e da página (20 na pasta de Sequências, incluindo o laço que pergunta de novo enquanto uma conta espera a Unipile); tipos limpos em contratos, API e web; Biome limpo nos arquivos tocados; pt-BR com 0 faltando. A suíte inteira do web passou, rodada em blocos por pasta: uma execução única travou no primeiro arquivo, que passa sozinho em 10 s, e um arquivo de `lib` falhou ao carregar uma vez e passou sozinho e na repetição do bloco (85 de 85 arquivos, 828 testes).

## Não verificado

- Nenhuma chamada real à Unipile: link hospedado, assinatura e formato dos eventos seguem como `unconfirmed:` até o primeiro uso de verdade.
- O webhook não alcança o `localhost`; só a conciliação manual foi pensada para esse caso, e ela é uma heurística.
- Salvar as credenciais pela tela exige `ALTHIUS_ADMIN_EMAILS` com o e-mail verificado de quem vai configurar; ela não está no `.env` local.

## O que falta para enviar de verdade

1. **Job do worker** que chame `dispatchDueSteps` com o cliente que enxerga todos os espaços e o remetente real (`createUnipileSequenceSender` com `senderAccountFor`).
2. **Respostas:** o webhook de mensagem recebida que vira interação e pausa a sequência. Hoje só `email_received` pausa; mensagem de WhatsApp ou LinkedIn pede um tipo novo.
3. **Primeiro envio real** para confirmar os campos `unconfirmed:` do adaptador.
4. **Conta Unipile:** criada pelo Kauê só depois de 1 a 3, para os 7 dias grátis não passarem sem uso. A chave entra pela tela de Sequências, nunca no chat nem em variável de ambiente.
