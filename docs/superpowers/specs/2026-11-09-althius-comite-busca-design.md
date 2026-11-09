# Buscar o comitê de compra de uma conta: desenho

Data: 2026-11-09. Estado: **aguardando aprovação**. Nada foi construído.

## O que é

Na seção "Comitê de compra" da página da conta, o usuário pede para achar **de 1 a 5 (ou mais) pessoas** daquela empresa, com **telefone, e-mail e LinkedIn** (a foto vem do LinkedIn). Ele escolhe **onde buscar** (a inteligência Althius e/ou os conectores que já ligou) e **qual bot** faz o trabalho. As pessoas voltam como **sugeridas**, e ele aceita ou descarta, como já funciona hoje.

## Por quê

Hoje o comitê só tem as pessoas que alguém cadastrou ou que um bot sugeriu por conta própria. O trabalho que mais vale numa conta, achar quem decide e como falar com essa pessoa, é manual. O telefone e o e-mail são o que faz a sequência de contato poder sair.

## Metas, não metas e o que seria um fracasso

- **Meta:** com um clique, trazer o número de pessoas pedido, com telefone e e-mail como foco primário e LinkedIn em seguida.
- **Meta:** o usuário escolhe as fontes. A inteligência Althius gasta créditos; os conectores dele usam as contas dele e **não gastam créditos**.
- **Não meta:** achar pessoas fora da empresa pedida, ou preencher o comitê sozinho sem o usuário pedir.
- **Fracasso:** gastar crédito sem avisar, cobrar por pessoa que não veio, repetir quem já está no comitê, ou mostrar "Treg" em qualquer lugar.

## Como funciona (decidido com o Kauê)

**Tela (opção A, escolhida):** dentro da seção, sempre à vista:
- **Onde buscar:** a inteligência Althius (marcada por padrão, com a indicação de que usa créditos) e um botão por conector **conectado** (Apollo, Hunter, Clay, Lusha, Apify). Os não conectados aparecem apagados, com o caminho para conectar.
- **Quantas pessoas:** 1, 2, 3, 4 ou 5 ou mais.
- **Bot:** seletor, como já existe em Enviar ao CRM.
- Botão **Buscar comitê**. Com a inteligência Althius marcada, mostra o custo máximo ao lado.

**Cascata:** **todas as fontes marcadas entram, mas a inteligência Althius vem primeiro**; os conectores só entram para completar o que faltar de cada pessoa (telefone, e-mail, LinkedIn). Foco primário: telefone e e-mail; depois LinkedIn.

**Quem executa:** o **bot escolhido**. O clique manda a ele um pedido já montado, do jeito de Enviar ao CRM e Buscar sinais novos (mesmo mecanismo `onAsk`), com:
- nome, CNPJ, site, segmento, cidade/estado e porte (dados da Receita que a conta já tem);
- as **pessoas que já estão no comitê** (para não repetir nem recobrar);
- quantas pessoas, as fontes marcadas **na ordem da cascata** e a regra de completar só o que falta;
- os cargos a procurar: as `Persona` do perfil da empresa (`vault/company.md`) quando existirem; senão os três papéis do comitê (decisor, influenciador, defensor).

O bot então: chama `committee_find` (inteligência Althius) → completa o que faltou com as ferramentas dos conectores marcados → grava cada pessoa com `contact_add` com `committeeRole`, que as deixa como **sugeridas**.

## Peças novas (backend)

1. **Ferramenta do bot `committee_find`** `{ accountId, count, roles? }`. Acha as pessoas por cargo na empresa e, para cada uma, busca e-mail e telefone; devolve nome, cargo, e-mail, telefone e LinkedIn. Não grava nada: quem grava é o bot, por `contact_add`.
2. **Dois métodos novos em `EnrichmentProvider`:** `people` (busca por cargo na empresa) e `phone`. O e-mail (`workEmail`) já existe. O adaptador fala com o serviço de enriquecimento do operador, como `RoutedEnrichment` já faz; o app nunca mostra o nome do fornecedor.
3. **Preço:** nova ação `enrich.committee_member` em `PLATFORM_ACTION_CREDITS`. **Sugestão minha (o Kauê confirma): 10 créditos por pessoa achada** (1 crédito = R$ 0,10 no modelo). O custo real medido de uma pessoa completa fica em torno de US$ 0,10 a 0,15. A cobrança é **adiantada e estornada** pelo que não vier, no mesmo desenho de `enrichWithCredits`: o custo real é gravado na entrada. "Achada" quer dizer: veio com e-mail **ou** telefone.
4. **Aprovação no chat:** `committee_find` entra em `SPEND_CONFIRMATION_BUILTIN_TOOLS`. O cartão mostra "Buscar até N pessoas de {empresa}? Custa até X créditos, devolvidos pelo que não for achado." (mesmo bloco `searchRun`, com um campo de pessoas no lugar de empresas). O usuário só clica.
5. **LGPD:** o tipo `committee_enrichment` **já existe** em `LGPD_KINDS`. A primeira busca de comitê pede o mesmo aceite da Descoberta e lembra a escolha.
6. **Foto:** o LinkedIn gravado no contato dispara a busca de foto que já existe (`photoCheckedAt`); nada novo.

## Peças novas (tela)

- Em `account-committee.tsx` e um arquivo novo ao lado (`committee-search.tsx`): chips das fontes, escolha de quantidade, seletor de bot e botão. A lista de conectores conectados vem do que o app já sabe (como `useSignalConnections`; o ponto exato de leitura é detalhe da implementação).
- O texto do pedido ao bot fica junto do de Enviar ao CRM (`useRequestTexts`), em português por tradução.
- Depois de clicar: o mesmo retorno que Enviar ao CRM já dá; as pessoas aparecem como sugeridas quando o bot grava.

## Depende de outro trabalho (em paralelo, Antigravity)

O grafo de ICP e o onboarding vão gravar o perfil em `vault/company.md`. Aqui eu só **leio** as `Persona` dele para escolher os cargos. Enquanto não existir, vale o padrão dos três papéis. A **nota de fit** (encaixe com o ICP, não o sinal) é um passo seguinte, que usa esse mesmo perfil, e não faz parte deste desenho.

## O que fica para quem constrói

Nomes e tipos exatos, a leitura da lista de conectores, o tratamento de falha parcial (achou 2 de 3), limite de 10 pessoas por pedido (**minha escolha**: "5+" vira um campo numérico até 10), e quem pode pedir (**minha escolha**: qualquer membro do workspace, como Enviar ao CRM).

## Perguntas que só o Kauê responde

1. **10 créditos por pessoa achada** está certo?
2. **Qualquer membro** pode pedir a busca, ou só dono e admin?

## Testes

Unitários e offline: preço e estorno por pessoa não achada; cartão de aprovação; `committee_find` com serviço de enriquecimento falso (achou tudo, achou parte, não achou nada, serviço fora do ar); texto do pedido ao bot com as fontes na ordem; tela com conector conectado e não conectado. A tela é conferida no navegador do Kauê (o do Claude não tem a sessão dele).
