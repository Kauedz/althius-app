# Catálogo de sinais enxuto: 70 sinais viram 13, cada um com um tipo escolhível

Data: 2026-11-10. Estado: **aprovado pelo Kauê em chat** ("Aprovo, pode fazer").

## Por quê

O catálogo tinha 70 sinais, quase todos a mesma busca com palavras diferentes (11 de notícias, 6 de vagas, 5 de
movimentação, 3 de anúncios…). Um teste real mostrou que só 24 tinham coletor próprio pronto e que 28 não tinham
coletor nenhum. Muitos ficavam "em breve" ou dependiam do bot pesquisar na web. O fit com o ICP é o que decide a
qualidade de uma busca, não a quantidade de sinais.

## O que muda

Cada sinal é uma fonte **geral** e tem **tipos** que estreitam o que se quer: "Notícias" vale para qualquer notícia, e o
tipo diz "captação", "fusão ou aquisição", "incidente"… "Anúncios" vale para todos os canais, e o tipo escolhe Meta,
Google ou LinkedIn. Um tipo carrega, no máximo, **palavras** que estreitam a busca e **fontes** que ele lê.

| Sinal | Tipos |
|---|---|
| Vagas | abertura, primeira vaga da função, crescimento de equipe, vendas/marketing/RevOps, dores nas vagas |
| Movimentação de pessoas | nova liderança, promoção ou saída, antigo comprador |
| Notícias | captação, fusão/aquisição, investimento, reestruturação, incidente, lançamento, novo projeto, parceria, processo/recuperação, imóveis e nova unidade, qualquer notícia |
| Anúncios | Meta, Google, LinkedIn |
| Publicações e conteúdo | LinkedIn, Instagram e Facebook, vídeos e podcasts, eventos |
| Reputação | Google Maps, Reclame Aqui, relatos de problemas |
| Menções e concorrência | marca ou concorrente, troca de fornecedor, discussões |
| Tecnologia | troca ou adoção de ferramenta, migração, certificação |
| Registro na Receita | empresa nova, nova filial ou sede, expansão para outro estado |

Default for `nova-empresa-aberta` is companies opened in the last 30 days (selectable 30/60/90). The official Receita CNPJ dump is monthly, so the window only returns companies present in the last imported month.
| Contratos públicos | (PNCP) |
| Financiamento BNDES/Finep | (BNDES) |
| Reengajamento | negociação parada, sem resposta, proposta recusada |
| Teste de atendimento | lead oculto |

## Decisões

- **Os ids antigos continuam valendo.** O id de um tipo é, quando existe, o id do sinal antigo (`rodadas`,
  `abertura-de-vagas`, `nova-empresa-aberta`…). Assim o que já está gravado (`typeId` de sinais, critérios de rodadas
  de Descoberta, prompts de rotinas) continua funcionando. Os outros ids antigos viram tipos por um mapa de equivalência.
- **Sai do catálogo** o que não tem fonte nem caminho: os 6 "em breve" (comportamento no site, pesquisa de temas,
  formulários, nova mercadoria importada), os "públicos" sem coletor (situação financeira, alvarás, repositórios, erros
  no site…) e as "verificações" soltas. **Viram filtro de ICP**, não sinal: Grupo A/CNAE eletrointensivo, calendário de
  safra, nova cooperativa, meta ESG. "Nova mercadoria importada" fica numa lista de futuro, até haver dado de importação.
- **A fonte "vagas por domínio" sai:** o serviço recusava a chamada (402) e as vagas do LinkedIn já cobrem o caso.
- **A tela** deixa de ter prateleiras por nicho, "mais ativos" e "sinal da semana", que não fazem sentido com 13
  sinais. Mostra os sinais por grupo, e ao ativar um sinal a pessoa marca os tipos que quer (nenhum marcado = todos).
- **Um monitor por sinal.** Os tipos marcados entram no pedido que o bot recebe; mudar os tipos depois é recriar o monitor.

## Testes

Catálogo (contagens, ids únicos, aliases resolvendo, tipos com receita), coletor (fontes do tipo, palavras do tipo),
`signal_collect` com id antigo e com id de tipo, a tela (escolha de tipos no diálogo) e a Descoberta (escolha de sinal).

## Prospecção pelo mesmo catálogo

A aba de prospecção e o filtro de sinal da Descoberta saem do mesmo catálogo: cada sinal que tem fonte de verdade
aparece com os tipos que a busca sabe procurar (por exemplo Vagas: abertura de vagas, crescimento de equipe; Registro na
Receita: empresa nova, nova filial, expansão). O que a busca grava é o id do tipo, ou o do sinal quando ele não tem tipos.

## Teste de atendimento (cliente oculto)

Cada teste pontuado guarda e mostra: o que a empresa respondeu (cada mensagem, com o tempo até ela e se foi bot ou
pessoa), o tempo até a primeira resposta e até a primeira de uma pessoa, o veredito (bom, regular ou ruim, a partir da
nota de 1 a 5) e se o atendimento é **conversivo** (perguntou sobre a necessidade, ofereceu orçamento, visita ou próximo
passo) ou apenas **simples**, que informa e deixa o lead correr atrás. Bot, humano lento ou resposta simples tornam a
empresa um bom prospect, e a frase do sinal diz isso.
