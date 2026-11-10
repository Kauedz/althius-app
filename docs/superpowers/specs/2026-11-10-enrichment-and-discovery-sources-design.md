# Fontes de dados: enriquecer o comitê e descobrir empresas (Treg + Apify)

Estado: **proposta, aguardando aprovação do Kauê**. Nada disto foi construído.

## 1. Objetivo

Hoje a busca de pessoas do comitê não devolve nada (a conta da Treg responde 402) e a Descoberta de empresas depende do Google Maps do Apify do próprio workspace, da base de CNPJ e da Treg. A meta é ter **várias fontes por tarefa**, tentadas em ordem da mais barata para a mais cara, sem gastar crédito quando não há resultado, e sem parar quando uma fonte falha.

Anti-metas: depender de um fornecedor só, cobrar o usuário por busca vazia, esgotar o orçamento do operador por causa de um cliente, mostrar o nome do fornecedor na tela.

## 2. O que já existe (conferido no código)

- `EnrichmentProvider` (`packages/adapters/src/enrichment.ts`): `people`, `workEmail`, `phone`, `person`, `company` e, opcionais, `companyLinkedin` e `linkedinEmployees`. Implementação única: `RoutedEnrichment` (Treg). `committee-fallback.ts` já faz uma cascata de duas etapas.
- `DiscoveryProvider` (`discovery-provider.ts`) com várias implementações: `RoutedDiscovery` (Treg), `RegistryBaseDiscovery` (base local de CNPJ, com filtros de CNAE, UF e porte), `createComposioApifyDiscovery` (ator `compass~crawler-google-places` na conta Apify **do workspace**, via Composio, sem custo de créditos), e as de sinais públicos (`PncpTenderDiscovery`, `BndesDiscovery`). `discovery-cascade.ts` completa CNPJ e dados do registro.
- Preço ao usuário do comitê: 1 crédito o perfil, +1 e-mail, +2 telefone, só pelo que for achado (PR #6).
- O 402 da Treg já é tratado como "sem saldo" (PR #8).

## 3. Desenho

### 3.1 Corrente de fontes, em dois lugares

Mesmo padrão para enriquecer e para descobrir: uma lista ordenada de fontes na mesma interface, cada uma com tempo limite próprio. Resposta com resultado para a corrente; vazia, erro ou estouro de tempo passa para a próxima; "sem saldo" tira a fonte da rodada.

- Enriquecimento: `ChainedEnrichment implements EnrichmentProvider`, compondo `RoutedEnrichment` (Treg) e `ApifyEnrichment`.
- Descoberta: `ChainedDiscovery implements DiscoveryProvider`, compondo as fontes de hoje e `ApifyDiscovery` (chave do operador).

### 3.2 Cliente do Apify e tabela de atores

- Cliente REST (`run-sync-get-dataset-items`), sem biblioteca nova, no adaptador. Chave **do operador**, guardada como a da Treg (`enrichment-settings.ts`) e cadastrada em `/admin/intelligence`.
- **Ordem (decidida pelo Kauê):** quando a pessoa escolhe "Inteligência Althius", entra a **inteligência da plataforma**, isto é, a corrente Treg + Apify do operador, **primeiro**, porque ela gasta os créditos da Althius. O Apify do workspace (Composio) vem **depois**, como os outros conectores.
- Os atores ficam numa **constante única**: id do ator, tarefa, como montar a entrada, como ler a saída, custo estimado e tempo limite. Trocar ou acrescentar um ator é uma linha. Pelo menos dois a três atores por tarefa, em ordem.
- Limite por execução (poucas pessoas, poucos domínios, poucas empresas) para um cliente não gastar o mês de todos. Orçamento grátis do Apify: US$ 5 por mês, único do operador.
- Sem saldo no Apify: trata como a Treg, pula a fonte, registra erro no log.

### 3.3 Treg com custo sob controle

- Tetos por tipo de consulta no lugar do teto único de US$ 0,25: pessoas 0,01; e-mail 0,015; telefone 0,03; página do LinkedIn 0,002 (valores iniciais, numa constante).
- Excluir os provedores que cobram busca vazia (`X-Treg-Route-Exclude`); manter o waterfall ligado.
- Preferir os gratuitos de pessoas: `quickenrich`, `leadsforge`, `dropleads`, `apollo`.

### 3.4 Ordem por tarefa

| Tarefa | 1ª fonte | 2ª fonte | 3ª fonte |
|---|---|---|---|
| Pessoas do comitê | Treg (gratuitos e por sucesso) | Apify: funcionários da página do LinkedIn | Treg, tetos maiores (opcional) |
| E-mail de uma pessoa | Treg `people.email.find` (tem `blitzapi` a US$ 0,0005) | Apify: atores tipo Apollo ("leads finder") e atores de funcionários com e-mail | contato genérico da empresa por domínio |
| Telefone de uma pessoa | Treg `people.phone.find` (tem `getleadsio` grátis; `blitzapi` só EUA) | Apify: atores tipo Apollo que trazem celular quando existe | telefone da empresa: domínio e Google Maps |
| Descobrir empresas | base de CNPJ local (grátis) e fontes de hoje | Apify: busca de empresas por filtros | Treg |

Os filtros da Descoberta (segmento ou CNAE, UF, cidade, porte, palavras) mapeiam para a entrada de cada ator.

### 3.5 Atores candidatos (preços dos anúncios; confirmar antes de usar)

- **Funcionários por LinkedIn, sem cookie:** `steadyfetch`, `enrichgrid` (não cobra quem não consegue coletar; limite de 25 pessoas por dia no plano grátis), `kaitoeasyapi`, `insights_data` (traz e-mail de trabalho), `lurkapi`.
- **Contato por domínio:** `pennydata` (US$ 0,001 por site com contato), `insight.solutions` (0,004 por domínio com contato), `lukehunter` (0,008, traz decisores), `jcwilk`, `gary_sells` (só e-mail, ~0,0015).
- **Pessoas com e-mail e telefone, tipo Apollo ou Clay (o Kauê aposta nesta linha para telefone de brasileiro):** `evascrape/b2b-leads-finder` (US$ 0,0045 por lead, traz celular quando existe, aceita filtro de local e título; plano grátis: 1 execução por dia com até 25 leads; taxa de US$ 0,03 por execução a partir de 20/11/2026), `devon_gtme/leads-finder` (país e cidade, confere a localização real da pessoa), `b2bsearch/b2b-leads-finder`, `scalelist/leads-finder` (países, estados e cidades), `peoplesearch/b2b-leads-finder`, `apidojo/apollo-scraper` (US$ 1 por mil, mas o anúncio é antigo). Alguns exigem login ou chave do próprio Apollo (`bovi`, `moving_beacon`): ficam de fora. Nenhum documenta filtro para a América Latina; é preciso pedir país a país ("Brazil"). **Cobertura de celular de brasileiro: a medir.**
- **Só EUA ou plano pago, fora do plano grátis:** `memo23/linkedin-phone-number-finder` (US$ 0,04 por perfil, só EUA) e `ryanclinton/person-enrichment-lookup` (US$ 0,15 por pessoa, exige plano pago).
- **Busca de empresas por filtros (LinkedIn):** `neuralverge` (indústria, porte e local; US$ 5 por mil), `data-slayer` (4 por mil), `saliga`, `deepmine` (0,99 por mil), `chirpy_polygon`, `harvestapi` (1 por mil), `themineworks`.
- **Banco B2B licenciado:** `peoplesearch/b2b-company-search` (US$ 1,50 por mil).
- **CNPJ por UF, CNAE e município:** `parsebird/brazil-cnpj-scraper` (cerca de US$ 0,02 por 20 empresas); `hipersoft`, `parseforge` e outros só consultam por CNPJ.
- **Google Maps:** `compass~crawler-google-places` (o que a Descoberta já usa).
- **Ainda a pesquisar:** extratores de Instagram de empresas, e diretórios brasileiros (Telelistas, GuiaMais, Econodata): não achei atores confirmados.

### 3.6 Cobrança

Sem mudança de lógica: 1 crédito o perfil, +1 e-mail, +2 telefone, só o que foi achado, venha de onde vier. A Descoberta segue cobrando por rodada.

### 3.7 Teto de custo real por workspace: R$ 30 por mês, repartido entre Treg e Apify

Decisão do Kauê: a Althius não gasta mais de **R$ 30 por mês, de custo real, por workspace** (a conta de créditos, que tem vários usuários dentro), somando Treg e Apify. É um teto de segurança sobre o que pagamos aos fornecedores, não o preço que o cliente paga.

- **Medição:** cada chamada que custa dinheiro grava seu custo real (a Treg e o Apify informam o custo na resposta) numa tabela nova, por workspace, fornecedor e mês. É uma tabela só de acréscimo (`PlatformProviderCost`: workspace, fornecedor, custo em micros, data, chave única para não contar duas vezes). Só adiciona tabela, então roda ao lado da versão anterior sem problema. A soma do mês vem do Postgres, que vale para várias instâncias.
- **Repartição:** o teto de R$ 30 é dividido em duas metades de R$ 15 (Treg e Apify). Quando uma metade acaba, a outra pode usar o que sobrou, até o total de R$ 30. Assim nenhuma fonte monopoliza o orçamento e a busca continua enquanto houver saldo de qualquer lado.
- **Antes de cada chamada paga:** a corrente confere o saldo do mês do fornecedor. Sem saldo, pula a fonte. Passou do teto total, a busca responde como pausada, sem cobrar crédito do usuário, e registra erro para o operador.
- **Câmbio:** o dólar do custo vira real por uma constante única de câmbio, que o Kauê ajusta.
- Rodadas paralelas podem passar do teto por uma chamada; o teto é suave. No Apify, cada execução também leva um limite de itens.
- O mês é o mesmo mês de créditos (fuso de Brasília).

Os R$ 30 de custo equivalem em número à franquia de 300 créditos (R$ 0,10 cada). Uma pessoa custa até 4 créditos (R$ 0,40) ao cliente e deve custar bem menos que isso de verdade, então o teto só é atingido por uso anormal.

## 4. Fases

1. Cliente do Apify, tabela de atores, `ChainedEnrichment` com a Treg ajustada (tetos e exclusões), atores de funcionários, a tabela de custo por fornecedor e o teto de R$ 30 com repartição. Chave do operador em `/admin/intelligence`. Inclui uma migração que só adiciona a tabela.
2. E-mail e telefone: atores tipo Apollo ("leads finder"), contato por domínio e Google Maps para telefone da empresa.
3. Descoberta: `ChainedDiscovery` com busca de empresas por filtros e CNPJ por UF e CNAE.
4. Saúde das fontes: aviso ao operador de qual fonte está sem saldo ou falhando.

Testes: offline e determinísticos, com resposta falsa de cada ator e um teste de conformidade único para todos os atores de uma mesma tarefa.

## 5. Riscos e o que não se sabe

- **Origem dos dados e termos de uso das fontes (LinkedIn e outras):** é risco da plataforma, tratado por ela. Decisão do Kauê: **nada disso aparece para o usuário**, nem aviso, nem texto, nem nome de fornecedor. O diálogo de LGPD que existe hoje antes da busca de pessoas é outro assunto (consentimento de dados pessoais) e não muda nesta proposta.
- **Telefone de pessoa no Brasil:** o Kauê aposta nos atores tipo Apollo e Clay, que dizem trazer celular quando existe. Não dá para saber a cobertura sem testar com empresas e pessoas reais brasileiras; onde não houver, o fallback é o telefone da empresa (Maps, domínio).
- **Atores mudam:** vários anúncios têm preço promocional, alguns estão marcados como obsoletos. Por isso a tabela tem mais de um ator por tarefa e a fase 4.
- **Orçamento único:** os US$ 5 são do operador e divididos entre todos os clientes.
- **Teto de gasto por execução** do Apify não foi confirmado; limitar por quantidade de itens até testar.
- **Cobertura no Brasil:** só se mede com empresas reais, depois que a Treg tiver saldo.

## 6. Decisões

Já tomadas pelo Kauê:
1. Risco das fontes é da plataforma e não aparece para o usuário.
2. A inteligência da plataforma (Treg + Apify do operador) entra primeiro; o Apify do workspace (Composio) depois.
3. Teto de custo real de R$ 30 por mês por workspace, repartido entre Treg e Apify.

Ainda em aberto:
1. O teto de R$ 30 também vale quando o cliente compra créditos extras (top-up), ou só para a franquia mensal?
2. O orçamento de US$ 5 do plano grátis do Apify é do operador e fica pequeno para vários clientes: subir para um plano pago do Apify quando houver clientes, ou manter o plano grátis e deixar a Treg com a maior parte da repartição no começo?
