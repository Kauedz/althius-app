# Modelo de operação: workspaces, acesso e créditos (bloco 6)

Decisões já tomadas por você: pessoas entram no mesmo workspace; você não vê workspaces de clientes sem convite; um saldo compartilhado por workspace; cadastro público fechado; cobrança por contrato, fora do app.

## O que já existe no código

- **Organização e workspace.** `Organization` agrupa; `Space` é o workspace; `SpaceMember` liga pessoas; `Invitation` já existe para convites.
- **Saldo de IA.** `ModelCreditAccount` guarda `balanceMicros` por **organização**, com lotes (`ModelCreditLot`) e um diário de lançamentos (`ModelCreditEntry`). Já é o "uso de IA".
- **Consumo por execução.** `UsageRecord` registra tokens e `costUsd` por workspace, bot e execução.

## Isolamento

Sem modo operador: nenhuma tela ou rota deve dar à sua conta leitura de workspaces alheios. Para suporte, o caminho é ser convidado como membro, o que fica registrado e o cliente pode revogar. Como o Postgres já usa RLS por workspace, o ponto a verificar é que **nenhuma rota administrativa contorne a RLS**. Isso vira uma auditoria de rotas antes de abrir para clientes.

## Entrada fechada

1. Contrato fechado fora do app.
2. Você cria a organização e o workspace (comando de operador ou tela interna) e convida o primeiro administrador por e-mail.
3. O administrador convida o time. O cadastro público é desligado por configuração, e o login só aceita e-mails convidados.

Pendência: confirmar como o cadastro está configurado hoje para decidir se basta uma variável de ambiente ou se falta código.

## Dois medidores

| Medidor | O que mede | Onde mora |
| --- | --- | --- |
| Uso de IA | tokens e custo real em dólar | `UsageRecord` e `ModelCreditAccount`, já existentes |
| Créditos da plataforma | ações da Althius: enriquecimento, busca, envio, consulta de dados | novo, mesmo desenho de conta, lotes e diário |

Os dois descontam do **mesmo saldo do workspace**, em unidades diferentes na tela de uso: o cliente vê um saldo e dois consumos.

## Como calcular o valor do crédito

1. Tabelar o **custo real por evento**: IA vem do `costUsd`; dados vêm do preço da chamada (por exemplo cada endpoint da Treg.to tem preço por chamada; CNPJ e a ponte do WhatsApp custam zero).
2. Somar uma **margem** única e definir 1 crédito como um valor fixo em reais (sugestão: 1 crédito = R$ 0,10, para que a maioria das ações custe um número inteiro pequeno).
3. Para cada tipo de evento, preço em créditos = `ceil(custo real × (1 + margem) / valor do crédito)`.
4. Revisar com dados reais depois de um mês de uso; a tabela fica em um único arquivo versionado.

## Decisões pendentes (suas)

- Margem desejada sobre o custo.
- Se o saldo vale por organização (como hoje) ou por workspace.
- Confirmar a sugestão de 1 crédito = R$ 0,10.
