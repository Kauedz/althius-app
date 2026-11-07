# Althius: adaptador Unipile v2, parte do envio — registro

Plano: `docs/superpowers/plans/2026-11-01-althius-adaptador-unipile.md`. Executado em 2026-11-01. Sem push, sem conta Unipile criada, sem chave em lugar nenhum.

## O que ficou

- **Camada de API** (`packages/adapters/src/unipile/`), copiada e adaptada do protótipo (`AppAlthius/supabase/functions/_shared/unipile/`), só v2 (`https://api.unipile.com`, prefixo `/v2/{account_id}/…`, chave de serviço no cabeçalho `X-API-KEY`):
  - `errors.ts`: recusa definitiva (4xx, menos 408 e 429), incerta (5xx, 408, 429, rede, resposta ilegível) e configuração ausente; `classifyProviderError` traduz o corpo da recusa em motivos (`invite_already_pending`, `not_connected`, `subscription_required`…).
  - `contract.ts` e `common.ts`: o pedido e a resposta de cada operação, em zod; o que o protótipo só presumia continua marcado `unconfirmed:` e opcional.
  - `client.ts`: cliente HTTP único. A chave nunca entra em erro nem em log; um arquivo de outra origem é baixado sem a chave; lê `Retry-After`.
  - `bridge.ts` e `readers.ts`: e-mail, abrir conversa, continuar conversa, convite do LinkedIn, perfil do LinkedIn (id nativo e se é conexão), link de conexão hospedado, desconectar conta (404 conta como já removida) e listar contas com estado.
- **Remetente de sequências** (`unipile/sender.ts`): `createUnipileSequenceSender` implementa `SequenceSender`. E-mail sai da caixa de quem aprovou a sequência; WhatsApp abre conversa com `<dígitos>@s.whatsapp.net` (número inválido não chama a Unipile); LinkedIn manda mensagem a uma conexão e convite, com a mensagem como nota, a quem não é (nota maior que 300 caracteres é recusada, nunca cortada; relação desconhecida é recusada, sem adivinhar). A conta Unipile de cada pessoa vem de um resolvedor injetado (`accountFor(userId, canal)`).
- **Despacho** (`sequence-dispatch.ts`): a mensagem leva `senderUserId` (quem aprovou). `SequenceSendRefused` é a recusa definitiva, que devolve o passo para pendente; qualquer outro erro é resultado incerto, o passo continua gasto (nunca sai duas vezes) e é contado em `uncertain`. Sequência sem quem aprovou não é despachada. O último passo, mesmo com resultado incerto, encerra a sequência.

## Achado no caminho

- O Zod do Althius é o 4, o do protótipo era o 3: um campo `z.unknown()` ausente passou a ser erro. Os ids soltos (`looseId`) e os campos de distância do perfil ficaram `.optional()`; sem isso, um perfil sem `distance` era lido como ilegível.

## Rulings

- Não porto o v1 da Unipile nem a camada de conferência de conversas do protótipo.
- A decisão de LinkedIn não tem "subtipo" no passo (o protótipo tinha convite, mensagem e InMail): "LinkedIn" quer dizer mensagem para quem é conexão e convite para quem não é.
- O WhatsApp sempre abre a conversa (`chats/send`); o protótipo continuava a conversa que já existia pelo banco, o que aqui ainda não existe.
- Falha na consulta do perfil do LinkedIn devolve o passo (nada saiu); falha no envio propriamente dito não devolve.
- O limite da nota do convite é 300 por padrão e configurável na criação do remetente.

## Verificado

- 61 testes das peças novas e do despacho verdes (cliente, contrato, ponte, leitores, remetente, despacho), com `fetch` simulado e sem rede; tipos limpos em adapters e api; Biome limpo nos arquivos tocados.

## Não verificado

- Nenhuma chamada real à Unipile. Os campos `unconfirmed:` (`users_ids` ou `user_ids`, onde vem o id do convite, qual campo traz a distância de rede, o formato dos anexos, os termos dos erros) só se confirmam no primeiro envio real.

## O que falta para enviar de verdade

1. **Contas remetentes:** tabela das contas Unipile por pessoa e canal, rota do link de conexão hospedado, retorno da conexão, estado da conta e reconexão, e o `accountFor` real. Telas WhatsApp e LinkedIn em Conexões.
2. **Respostas:** webhook da Unipile v2 (assinatura `unipile-signature`, HMAC-SHA256 do corpo) que vira interação recebida e pausa a sequência; hoje só `email_received` pausa, e mensagem de WhatsApp ou LinkedIn pede um tipo novo.
3. **Job do worker** que chame `dispatchDueSteps` com o cliente que enxerga todos os espaços e o remetente real.
4. **Configuração da chave** pelo ponto de configuração de conexão que o app já tem, nunca por variável de ambiente nova.
5. **Conta Unipile:** criada só quando 1 a 4 existirem, para os 7 dias grátis não passarem sem uso.
