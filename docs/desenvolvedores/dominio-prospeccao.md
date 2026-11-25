# Domínio da prospecção

Este documento descreve o **modelo de dados e as regras** do que o produto faz para times comerciais: contas, contatos, sinais, sequências, aprovações e créditos. Os nomes entre crases são os do Prisma (`packages/db/prisma/schema.prisma`).

## Contas e contatos

| Modelo | Papel |
| --- | --- |
| `TargetAccount` | Uma **empresa**: nome, site, CNPJ, segmento, etapa, fit, responsável, localização, vínculo com CRM. Pertence a um **espaço**. |
| `TargetContact` | Uma **pessoa** da conta, com cargo e papel no **comitê de compra** (`decisor`, `influenciador`, `campeão`) e estado (sugerido, aceito, descartado). Tem a **origem** do dado e a confiança. |
| `TargetContactHandle` | Cada **endereço** de contato: vários e-mails, telefones e perfis por pessoa. |
| `TargetAccountSignal` | Um **sinal** registrado na conta, com a fonte e a data. |
| `TargetInteraction` | Cada **interação**: e-mail, mensagem, ligação, reunião, observação. Alimenta a linha do tempo e **pausa a sequência** quando é uma resposta. |
| `AccountNote` | Notas livres. |
| `AccountCrmLink` | Vínculo com a empresa no CRM, e as notas lidas de lá. |

Regras:

- **Calor** (1 a 3): soma sinais nos últimos 30 dias, três ou mais sinais, e fit confirmado. Conta fora do perfil fica limitada a 1.
- Criar uma conta que **já existe** completa os campos vazios, **sem duplicar**.
- Um **contato excluído** some, mas as interações continuam no histórico da empresa, e os passos de sequência que esperavam por ele são pulados.
- O aviso de **LGPD** é mostrado antes da primeira conta; a base legal é do usuário.

## Descoberta

A busca de empresas (`discovery.ts`, `discovery-rounds.ts`) filtra por atividade (CNAE), local, porte, Simples, abertura, matriz ou filial, telefone, site, nota e sinais. Ela:

1. consulta a **base de CNPJ** importada (Receita Federal);
2. para buscas descritas em palavras ou que pedem site, pode consultar primeiro a **busca web** (`WEB_SEARCH_PROVIDER=searxng`, com reserva em **Tavily** via `WEB_SEARCH_FALLBACK=tavily` + `WEB_SEARCH_API_KEY` e cache de 24 h) antes de acionar o mapa pago (Apify), confirmando cada site na base da Receita;
3. para um **sinal obrigatório**, consulta a fonte prevista na receita do sinal (por exemplo, a Biblioteca de Anúncios da Meta ou fontes de vagas); se essa fonte falhar, a rodada termina com erro em vez de remover o sinal ou aprovar empresas sem evidência;
4. completa e confere com outras fontes;
5. entrega **candidatos** (`DiscoveryCandidate`) para revisão: enviar para Contas, dispensar ou excluir (a exclusão bloqueia o CNPJ e as filiais);
6. cobra **só o que foi entregue**, com reserva antes e estorno do resto.

Buscas podem ser **salvas** e rodadas depois (por um bot, pelo `reconcileDiscovery`).

## Sinais

O **catálogo** fica em `packages/core/src/signal-catalog`: famílias, nichos e tipos de sinal, com a fonte de dados de cada um. Monitorar um sinal cria uma **rotina** (`Signal · …`) que percorre as contas, confere o que mudou e registra só os fatos novos. Uma fonte pode exigir conexão (`data-source-catalog`). Os **testes de atendimento** (cliente oculto) usam `SignalProbe`: rascunho aprovado por humano, envio por um WhatsApp de teste, avaliação, e limites (por mês e **uma vez a cada 90 dias por empresa**).

## Sequências

| Modelo | Papel |
| --- | --- |
| `TargetSequence` | A cadência de uma conta: estado (`proposta`, `ativa`, `pausada`, `encerrada`, `rejeitada`). |
| `TargetSequenceStep` | Um passo: canal, contato, conta remetente, texto com variáveis `{{...}}`, espera em dias úteis, status de envio. |
| `SenderAccount` | A conta (e-mail, WhatsApp, LinkedIn) **de uma pessoa** de onde o passo sai. |

Regras:

- O bot propõe; **uma pessoa aprova a sequência inteira, uma vez**.
- **Resposta** do contato pausa a sequência; **reunião** a encerra; **conta arquivada** pausa; **conta remetente perdida** pausa com `sender_lost`.
- Passo com **variável sem valor** é retido, e não enviado quebrado.
- Janela de horário, limite diário/semanal, minutos entre envios, fuso e feriados remarcam o passo (`sequence-times`).
- Só o **responsável** da conta inicia sequências.

## Aprovações

- `ActionApprovalRule` e `UserActionApprovalRule`: regras por ferramenta (**permitir**, **perguntar**, **auto**, **bloquear**), por conta e por espaço.
- `ActionAutoReviewPreference`: o modelo de decisão do modo **Auto**.
- Pedidos pendentes viram **cartões** na conversa e itens na página **Aprovações**. Veja [`approvals.md`](../approvals.md).
- Efeitos externos aprovados passam por `ExternalEffect` com **chave de efeito**, para não duplicar.

## Créditos e custos

Há **dois medidores**, no mesmo saldo do espaço, em unidades diferentes:

| Medidor | Mede | Onde |
| --- | --- | --- |
| **Uso de IA** | Tokens e custo real em dólar. | `UsageRecord`, `ModelCreditAccount`, `ModelCreditLot`. |
| **Créditos da plataforma** | Ações do Althius: enriquecimento, busca, envio, consulta de dados. | `platform-credits.ts`, `provider-costs.ts`. |

Regras:

- O saldo é por **organização**: **créditos mensais** (renovam e expiram) mais **recargas** (não expiram).
- Toda ação paga **reserva** antes e **estorna** o que não foi entregue. Ações gratuitas (monitoramento de fontes públicas) não cobram.
- O preço em créditos de cada evento é `ceil(custo real × (1 + margem) / valor do crédito)`, numa **tabela única e versionada**.
- **Teto de custo por cliente** (em reais, por mês, editável): ao atingir, a chamada em andamento termina, nenhuma nova começa e o cliente vê "limite mensal de dados atingido", **sem nome de fornecedor**. Só a inteligência da plataforma entra no teto; a IA e as contas do próprio cliente, não.
- A reserva do teto trava a linha de `platform_credit_accounts` (`provider-costs.ts`) e o uso é registrado em `provider-hold.ts`.

## Espaços, organizações e papéis

`Organization` agrupa; `Space` é o workspace; `SpaceMember` liga pessoas, com papel **proprietário**, **admin** ou **membro**; `Invitation` cuida dos convites. Quem opera o servidor **não** lê dados de espaços alheios: o suporte entra como membro convidado.
