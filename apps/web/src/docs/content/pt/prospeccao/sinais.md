# Sinais

Um **sinal** é um fato que indica que uma empresa pode estar pronta para comprar: uma vaga aberta, uma notícia, um anúncio, uma mudança de liderança. Os sinais avisam a **hora certa** de abordar, e deixam a conta mais quente.

Abra **Sinais** na barra lateral.

## As duas partes da tela

- **O catálogo:** prateleiras com os sinais que o Althius sabe vigiar, agrupados por tema. Há modelos prontos por nicho.
- **Meus sinais:** os que você já está monitorando, com quantos monitoramentos estão **Ativos**, as **Contas quentes** e botões para **Pausar** e **Retomar**.

## O que existe no catálogo

Entre os temas estão:

| Tema | Exemplos |
| --- | --- |
| **Vagas** | Primeira vaga de uma função; dores e projetos descritos nas vagas; crescimento de equipe. |
| **Notícias e presença** | Investimento anunciado, fusão ou aquisição, novo projeto ou mudança estratégica. |
| **Pessoas e equipes** | Nova liderança; movimentação de pessoas; antigo comprador em outra empresa. |
| **Tecnologia** | Troca ou adoção de ferramenta. |
| **Reputação** | O que clientes dizem da empresa; Reclame Aqui. |
| **Anúncios** | O que a empresa veicula no Google, no LinkedIn ou na Meta. |
| **Registros e contratos** | Empresa nova, filiais, financiamentos do BNDES, contratos públicos (PNCP), dívida ativa, processos judiciais, compensação de tributos, frota de veículos, lojas virtuais, cadastro no PAT. |
| **Relacionamento** | Reengajamento: negociação parada, proposta recusada, ausência de resposta. |
| **Teste de atendimento** | O cliente oculto (veja abaixo). |

Cada tipo diz de onde vem a informação e se tem custo.

Os sinais que ainda não têm fonte de dados aparecem como cartões com a etiqueta **Em breve**. Dá para abrir e ler o que eles vão vigiar, mas ainda não dá para monitorá-los.

## Monitorar um sinal

1. Abra um sinal do catálogo.
2. Escolha **qual bot** vai vigiar.
3. Defina a **Agenda**: **Todo dia útil** ou **A cada semana**.
4. Toque em **Monitorar**.

O Althius cria uma [rotina](/docs/conversar/rotinas) para esse sinal. A cada rodada, o bot percorre as contas da sua lista, confere se o sinal aconteceu desde a última vez e **registra só o que for novo**, com uma frase curta e a fonte. O sinal aparece na conta e esquenta o calor dela.

Também dá para **Procurar empresas novas com este sinal**: o bot busca empresas que **ainda não estão** na sua carteira e mostram esse sinal. Elas chegam na [Descoberta](/docs/prospeccao/descoberta).

Para **descrever um sinal** que não está no catálogo, converse com o bot.

## Conectar uma fonte de dados

Alguns sinais precisam de uma fonte de dados conectada (por exemplo Google, LinkedIn ou Meta). Quando falta, o sinal mostra *Este sinal precisa de uma fonte de dados* e o botão **Conectar fonte de dados**. Termine a conexão na janela que abrir.

- **Peça a um dono ou admin** do espaço, se você não puder conectar.
- Fontes marcadas **Beta** podem mudar. As marcadas **Em breve** ainda não existem.
- Fontes de **dados públicos** (como a Receita e o PNCP) não pedem conexão.
- Algumas fontes **cobram direto na sua conta** do serviço, e nesses casos o Althius não cobra créditos.

## Teste de atendimento (cliente oculto)

Esse sinal especial **escreve para a empresa como um cliente real** e mede como ela atende: se respondeu, em quanto tempo, se foi um robô ou uma pessoa, e se a resposta levou a uma venda. Empresas com atendimento ruim ou lento são ótimas oportunidades para quem vende atendimento, automação ou vendas.

Como funciona:

1. **Conecte um WhatsApp de teste.** Use um número **pessoal, não empresarial**, para a empresa não desconfiar. Esse número só serve para testes, nunca para sequências.
2. O bot **rascunha** uma pergunta curta e natural para cada empresa, como um cliente escreveria. Ele nunca fala em Althius nem em vendas.
3. **Você aprova cada teste** em **Para aprovar** antes de qualquer envio (**Aprovar e enviar**), ou **Descarta**.
4. O bot acompanha a resposta e **avalia**: quem respondeu, tempo, **qualidade de 1 a 5**, se foi *conversivo* (perguntou a necessidade ou ofereceu um próximo passo) ou só *simples*, e se fez follow-up. Números sem WhatsApp são pulados sem custo.

Limites para evitar abuso:

- Há um **número máximo de testes por mês** (a tela mostra *"N de M testes neste mês"*).
- **Cada empresa é testada uma vez a cada 90 dias.**
- Cada teste gasta uma quantidade de créditos, mostrada na tela.

> **Atenção.** A conexão do WhatsApp **não é oficial**, e o WhatsApp pode limitar ou banir o número. Use com responsabilidade e de acordo com a LGPD: uma pergunta curta e real por empresa.

## Dicas

- Comece com 2 ou 3 sinais, não com todos. Sinais demais geram ruído.
- Escolha sinais que **mudam a sua abordagem**: por exemplo, uma vaga de vendas aberta indica que a empresa está investindo em vendas.
- Veja na conta se os sinais estão **Válidos** ou **Expirados** antes de abordar.
