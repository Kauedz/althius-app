# Althius: front-end, marca, mascote e avatares (design)

Data: 2026-10-30. Status: **aprovado pelo Kauê em 2026-10-30, com o mascote chamado Orbe.** Filho do documento `2026-10-30-althius-visao-geral-design.md` (projeto 1, marca, e a parte visual do projeto 2). Nenhum código foi escrito.

Convenção: **[Decisão]** foi dita ou confirmada pelo Kauê. **[Chamada minha]** vale até ele corrigir.

## 1. O que é e por quê

O app hoje se parece com o Althius (nome, fantasminha, cores, menu). O Althius precisa parecer **outro produto**: nome, cores, tipografia, menu e personagens próprios, com o layout do protótipo `Kauedz/Althius` (kanban de contas, página da conta com comitê, catálogo de sinais). O motor (bots, rotinas, conectores, billing) continua sendo o do Althius.

## 2. Metas, não-metas e anti-metas

**Metas**
- Quem abre o app vê Althius do primeiro ao último pixel: nome, logo, cores, fonte, menu, avatares e mascote.
- As telas de Contas, Kanban, página da conta, Sinais e Sequências existem e navegam, primeiro com dados simulados.
- Cada bot tem um avatar espacial (planeta, sol, lua com olhinhos) que só muda de cor.

**Não-metas (por enquanto)**
- Ligar as telas ao motor real: isso é o projeto 2.
- App mobile e app desktop: **não existirão** (decisão do Kauê). O acesso é pelo navegador, e a conversa com os bots fora dele é por Telegram e WhatsApp.
- Mexer na lógica de bots, chat, aprovações, rotinas ou billing.

**Anti-metas (seria fracasso mesmo funcionando)**
- Sobrar o nome "Althius" ou o fantasminha em qualquer tela, e-mail ou ícone visível ao cliente.
- Quebrar bots existentes: um bot salvo com avatar antigo precisa continuar aparecendo.
- Cor fixa no código, fora do gerador de tokens.

## 3. Decisões

**[Decisão]**
- **O menu lateral do Althius é o principal.** O chat dos bots do Althius vira o módulo "Agentes".
- **Mascote:** um astronauta chamado **Orbe**, em estilo de **massinha**, que combine com o logo e o design do Althius.
- **Avatares dos bots:** corpos espaciais (planetas, sol, lua, e similares) **com olhinhos**; o usuário só troca a **cor**. Mantém o estilo visual do Althius.
- Nome do produto: Althius. Tema escuro como padrão do manual de marca, com tema claro.
- **Os nomes que aparecem no navegador também viram Althius** (classes de CSS, chaves salvas, atributos e cabeçalhos), para quem inspecionar a página ver só Althius. Ficam como estão só os nomes que o navegador não mostra: nomes de pacote, variáveis de ambiente e pastas.
- **O manual de marca v2.0 é a fonte das cores, da tipografia e do logo;** o repositório Althius é a fonte do layout (decisão do Kauê).

**[Chamada minha]**
- **Avatares em SVG**, não em imagem: precisam trocar de cor e ficar leves. O visual de massinha vem de camadas de gradiente, brilho suave e sombra de contato, calculados a partir da cor escolhida.
- **O astronauta também em SVG**; uma versão em imagem "de massinha de verdade", gerada por modelo de imagem, é opcional para páginas de apresentação e depende de aprovação de custo.
- Novo conjunto de avatar `althius` ao lado de `organic`; o conjunto `althius` (fantasminha) sai das opções do estúdio de avatar. Bots que já usam `althius` continuam renderizando como hoje.
- (Resolvido) O mascote se chama **Orbe**, escolha do Kauê.
- Novos bots nascem com um corpo espacial escolhido pelo nome do bot (estável), em vez dos corpos orgânicos.
- Tradução: textos novos nascem em português do Brasil.

## 4. Identidade

- **Tokens:** as cores do Althius (`--al-*` do protótipo: fundo `#131313`, superfície `#1c1c1c`, tinta `#f4f4f4`, destaque `#f7054f` para `#fd6d1f`, sucesso, atenção, erro, e o tema claro com fundo `#f4f4f4`) entram **pelo gerador de `packages/ui-tokens`** (fonte única em TypeScript que gera o `tokens.css`). Nada de hex solto, como exige o `AGENTS.md`. A regra do Althius de "app monocromático, só os bots têm cor" muda para a identidade do Althius.
- **Fonte:** Oswald (títulos e corpo, como no protótipo) e Indie Flower só em detalhes manuscritos, via `@fontsource`.
- **Logo:** o protótipo usa um logo **provisório** (Λ com um ponto de destaque e a palavra ALTHIUS em Oswald 600). **Precisamos do arquivo-mestre em vetor** do Kauê; até lá usamos o provisório.
- **Nome:** trocar "Althius" por "Althius" em 24 arquivos de código da interface (49 ocorrências) e nos catálogos de tradução; favicons, ícones do app e o ícone do desktop gerados a partir do logo.

## 5. Casca (menu e navegação)

Menu do Althius: seletor de workspace, Onboarding com porcentagem, e os módulos **Contas e Contatos, Sequências, Agentes, Sinais, Aprovações, Conexões, Configurações**, com o usuário e o tema no rodapé.

| Módulo | O que abre |
| --- | --- |
| Agentes | O chat dos bots, grupos e espaços do Althius, como hoje |
| Aprovações | As aprovações do Althius |
| Conexões | A tela de Integrações com o catálogo curado |
| Configurações | As configurações do Althius, com a marca nova |
| Contas e Contatos, Sinais, Sequências | Telas novas (seção 6) |
| Onboarding | O onboarding do Althius adaptado ao Althius (papel, empresa, site, ICP) |

**Conversa fora do navegador:** o Althius já permite falar com um bot por Telegram, WhatsApp, Slack, iMessage e SMS (Configurações, Mensagens: o usuário escolhe o bot e envia um código pelo app de chat). O operador configura as credenciais no servidor e precisa de um **endereço público** para os webhooks (o Telegram só entrega por webhook). Isso é infraestrutura do projeto 1 e não faz parte das fases visuais; no WhatsApp, o canal oficial pede o WABA ID da Meta.

## 6. Telas novas (fatiadas, com dados simulados)

Cada tela vem do protótipo e fala com uma **fonte de dados simulada** (a mesma fronteira `fonte` do Althius), então o layout fica pronto antes do motor. A ligação ao motor real é o projeto 2.

1. **Contas:** abas Contas, Contatos e Descobertas; tabela e **Kanban** com os estágios (Descoberta, Quente, Fit, Em abordagem, Respondeu, Reunião, No CRM, Descartada); selo de sinais, aderência e pilha de avatares do comitê.
2. **Página da conta**, numa só rolagem: sinais, contatos (com foto), interações, sequência, comitê de compra (aceitar ou descartar) e Receita Federal.
3. **Sinais:** catálogo por famílias e nichos, "Sinal da semana", meus sinais e "Descrever um sinal".
4. **Sequências:** lista e detalhe com os tetos por canal.

## 7. Mascote e avatares

**Como o app faz hoje** (verificado): cada bot guarda `#COR::shape_N` (8 formas do mascote) ou uma cor, ou uma imagem; o contrato `BotAvatarSetSchema` tem `organic` e `althius`; o estúdio de avatar tem abas "Original" e "Althius" e uma grade de 8 formas com seleção de cor; os corpos são SVG e o `LogoAvatar` (o fantasminha) tem animações de atividade.

**Como fica o Althius** (revisado em 2026-10-30, depois que o Kauê viu o estúdio de avatar rodando):
- **Orbe é um alien**, não um astronauta (o Kauê deixou em aberto: "pode ser um alien"). Escolha minha: o corpo recebe a cor que a pessoa escolhe, como o fantasminha faz hoje, o que um traje de astronauta com visor não permitiria. Estilo massinha 3D, olhos grandes, duas antenas e as duas mãos. Ele **substitui o fantasminha** (conjunto `althius`) com as mesmas animações de atividade (parado, trabalhando, erro): o desenho muda, as âncoras de olhos e mãos ficam.
- **Corpos celestes no lugar dos personagens de "Original"**: planetas, estrelas, luas e sóis, cada um com olhinhos, e a única escolha é a cor. São **8 corpos**, uma fileira só na grade (hoje são 16: 8 orgânicos e 8 formas fixas).
- **Sem conjunto novo no contrato.** Os identificadores gravados `organic` e `althius` continuam; só o desenho muda. Valores `#COR::shape_N` e bots sem forma escolhida passam a mostrar o corpo celeste de índice N ou o do id do bot, então nenhum dado guardado quebra e não há migração.
- **Estúdio de avatar:** duas abas com os nomes "Planets" e "Orbe" (traduzidas), uma fileira de 8 corpos e a linha de cores.
- **Estilo massinha:** forma gorda e arredondada, superfície fosca, brilho suave no alto, sombra de contato embaixo, cor a partir de um gradiente da cor escolhida.
- **Fora desta fase:** onde mais o Orbe aparece (estados vazios, carregamento, onboarding). Entra só se o Kauê pedir.

## 8. Fases

1. Identidade: tokens, fonte, logo provisório, nome, favicons e ícones, tema escuro e claro.
2. Mascote e avatares: Orbe (alien) no lugar do fantasminha, 8 corpos celestes no lugar de "Original" e o estúdio.
3. Casca: menu do Althius e mapeamento dos módulos.
4. Contas e Kanban.
5. Página da conta.
6. Sinais.
7. Sequências.

Cada fase tem plano próprio, testes e uma conferência sua no navegador antes da seguinte.

## 9. Restrições

- `AGENTS.md`: cores só por tokens do gerador; componentes `shadcn` vendorizados só do registro oficial; texto mínimo; acessibilidade com nomes curtos; textos novos em catálogo de tradução; sem variável de ambiente nova.
- O código do app mobile continua no repositório e compartilha o contrato do avatar: mudar com opcionais e valores padrão, para não quebrar o que compila.
- Mudanças de interface seguem o fluxo de revisão visual no navegador, já que não há teste de componente para essas telas.

## 10. Em aberto

- (Resolvido) Nome do mascote: Orbe.
- Arquivo-mestre do logo em vetor (o manual v2.0 também lista isso como pendência).
- **Exceção ao capítulo 09 do manual** ("a Althius não usa ilustração de personagem"): confirmar se o Orbe e os avatares de planetas valem como exceção, só dentro do produto.
- Se o conjunto `organic` ("Original") continua visível no estúdio ou some também.
- (Resolvido) Não haverá app mobile nem desktop.
- Se o astronauta ganha uma versão em imagem gerada por modelo, e com qual orçamento.

## 11. Verificado e não verificado

**Verificado:** estrutura do contrato e do estúdio de avatar; o `LogoAvatar` como renderer do fantasminha; o protótipo Althius roda e usa a mesma pilha (React 19, Tailwind 4, shadcn e Base UI); 49 ocorrências de "Althius" em 24 arquivos de código da interface.
**Não verificado:** como ficam as 8 formas espaciais com a animação de atividade; o app mobile com o conjunto novo; o tamanho exato do trabalho de renomear ícones do desktop e do mobile.

## 12. Manual da marca v2.0 (lido em 2026-10-30)

Onde este documento e o manual divergem, **vale o manual** (capítulos 6, 7 e 11), exceto no layout, que segue o repositório Althius.

**Conceito.** "Altius" é latim para "mais alto"; altura é campo de visão, não superioridade. Tom: barulhento e sóbrio ao mesmo tempo; nunca robótico, amador, genérico ou exagerado. Frase de marca: "Toda venda começa antes." (sempre igual, com o ponto final; nunca traduzida nem dentro do logo). Frase comercial: "Sinais de compra, não listas."

**Quatro princípios:** silêncio como luxo (espaço vazio é intencional); **cor é sinal** (rosa e laranja marcam o que importa, no máximo 10% da peça); número honesto (nunca arredondar para cima); pessoa antes de sistema (sem jargão em inglês quando há palavra em português).

**Cores.** Grafite `#131313`, osso `#F4F4F4`, rosa sinal `#F7054F`, laranja sinal `#FD6D1F`. Apoio: brasa `#FF4F2C`, grafite 2 `#212121` (superfície), grafite 3 `#353535` (filete), névoa `#8E8E8E` (texto secundário), cinza `#C1C1C1`. Funcionais, só em interface: sucesso `#2E7D5B`, atenção `#C79A1F`, erro `#C0392B`. Gradiente: ângulo fixo de 100°, rosa de 0 a 45% e laranja a 100%; só em detalhe (palavra-chave, CTA, ponto do símbolo, avatar); nunca em fundo de página inteira. Volume: 60% grafite, 30% osso, 7% rosa, 3% laranja. **O fundo padrão do digital é grafite.**

**Tipografia.** Oswald (200 para display e números, 300 para títulos e texto corrido com entrelinha 1,6, 400 em maiúsculas com entreletra 0,18em para rótulos, 500 para ênfase, 600 só na palavra ALTHIUS). Indie Flower só para anotação humana, nunca em título, número, botão ou texto longo. Duas fontes, dois papéis.

**Logo.** O Λ (o "A" sem a travessa) com um ponto de sinal acima e à direita. Malha em x (espessura da haste): altura 6x, largura 5,1x, ponto 1,5x, folga ponto-haste 0,3x, folga símbolo-palavra 4x, altura da palavra 3,2x. Versões: principal (grafite com ponto rosa), negativo (osso com ponto rosa sobre grafite, padrão do digital), vertical, avatar e favicon (símbolo isolado), sobre cor e uma cor. **Em 32 px o ponto fecha: favicon e ícones pequenos usam só o Λ.** O logo do site é o arquivo-mestre; o vetor em SVG ou AI continua pendente.

**Ícones.** Traço de mão, não de régua: malha 24x24, traço 1,8 px, terminais arredondados, sem preenchimento, sempre grafite ou osso; rosa só em um elemento quando algo foi detectado. Há 74 ícones desenhados (20 de marca, 24 de produto, 24 de painel). **Temperatura da conta:** quente é o fogo (sempre rosa), morna é a brasa (sempre laranja), fria é o gelo (sempre névoa), com o número de sinais ao lado.

**Interface (capítulo 11).** Tokens `--al-bg`, `--al-surface`, `--al-line`, `--al-ink`, `--al-ink-muted`, `--al-accent`, `--al-accent-2`, `--al-gradient`; espaçamento em escala de 4 (4 e 8, 16 e 24, 40 e 64, 96 e 128); raio 0 em botões e campos e 16 px só em cartões; foco com contorno rosa de 2 px e afastamento de 3 px; **estado de carregamento usa "o pulso" (um ponto emitindo anéis desenhados à mão), nunca spinner genérico.**

**Ilustração.** "A Althius não usa ilustração de personagem"; o que a substitui é o diagrama à mão, com o mesmo traço dos ícones.

**Pendências que o próprio manual lista:** vetor do logo, razão social e CNPJ, fotos oficiais do time, prova social, arquivos de fonte licenciados.

### Onde o protótipo e o manual divergem (chamadas minhas)

- **Cores:** o protótipo usa superfície `#1C1C1C` e filete `#2E2E2E`; o manual manda `#212121` e `#353535`. Adoto o manual. Sucesso e erro do manual não passam 4,5:1 como texto sobre grafite; uso os valores do manual em preenchimento e uma variante mais clara só para texto, com teste de contraste.
- **Raio:** o protótipo arredonda botões e campos; o manual manda raio 0. Mantenho o protótipo, porque você pediu o layout dele. Mudar é um valor num lugar só.
- **Ícones:** ficam os ícones que o app já tem (`lucide-react`). **O conjunto desenhado à mão do manual não será usado** (decisão do Kauê: não gostou do traço no aplicativo). O carregamento "pulso" do manual fica em aberto.
- **Orbe e planetas:** contradizem o capítulo 09 do manual. É decisão do Kauê (dono da marca); a recomendação é valer só dentro do produto, nunca no logo, em LinkedIn, deck ou papelaria.
