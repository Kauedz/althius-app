# Descoberta: encontrar empresas novas (desenho para aprovação)

Status: **proposta, nada construído.** Escrito em 2026-11-06 a partir da conversa com o Kauê.

## Intenção

Hoje os Sinais vigiam contas que o usuário já tem. Falta o passo anterior: **achar empresas novas** que combinam com o que o usuário vende, de forma recorrente, com localização, e mandar as boas para Contas. A aba **Descoberta** entra em Contas e Contatos (terceira aba, depois de Contas e Contatos).

Anti-objetivos: não vira um segundo CRM; não mostra dados pessoais antes de o usuário aceitar a responsabilidade; não depende de vendor (Treg, Apify, Apollo, Hunter ficam atrás de uma interface neutra, regra do AGENTS.md).

## Decisões fechadas (Kauê)

1. **Exclusão ensina só a empresa e as filiais** (mesma raiz de CNPJ, 8 primeiros dígitos). Não há aprendizado por semelhança.
2. A Treg é paga pelo Kauê e os termos dela permitem o uso; a cobrança ao cliente é em créditos da plataforma.
3. **LGPD é responsabilidade do usuário**; a Althius é o canal. Um pop-up de aceite aparece ao enviar para Contas, com "Concordar e não mostrar mais".
4. Foco no Brasil; estrutura aberta a outros países.

## Peças

### 1. Rodada
- Uma **rodada** guarda: critérios (segmento, porte, estado/cidade, palavras-chave, sinal alvo), fonte, frequência (manual, 1x ou 2x ao dia), teto de créditos por execução, estado ligada/desligada.
- Os critérios nascem numa conversa com o bot ("descrever a busca"); o bot só preenche a rodada. Quem executa é o **worker** (tarefa do servidor, uma instância por vez via claim no Postgres), não o bot: mais barato, sem depender de modelo e sem busca duplicada em várias instâncias.
- Cada execução estima o custo antes, para ao atingir o teto e registra o que gastou.

### 2. Candidatas
- Resultado da rodada vai para uma lista própria (**candidatas**), separada de Contas. Só **dados da empresa** (nome, CNPJ, site, segmento, localização, motivo do achado). **Nenhum dado de pessoa** nesta etapa.
- Três saídas: **Enviar para Contas** (pop-up de LGPD), **Descartar** (some desta lista) e **Excluir** (entra na lista de exclusão: a empresa e suas filiais não voltam em rodada nenhuma).
- Deduplicação: por CNPJ raiz e por domínio, contra Contas, candidatas e exclusões.

### 3. Localização obrigatória
- A conta ganha endereço estruturado: rua, número, complemento, bairro, cidade, estado, CEP, país, latitude e longitude. Hoje só existe `registryData` (a consulta de CNPJ da BrasilAPI costuma trazer logradouro, número, bairro, CEP, município e UF; confirmar na resposta real antes de construir).
- **Nunca se descarta uma empresa por falta de endereço**: é um lead. Candidata sem localização é completada sozinha (CNPJ para endereço, CEP para coordenadas, centro do município como reserva). Se não houver jeito, ela segue normal na lista, na busca, nos filtros e no envio para Contas, marcada "Sem localização".
- No mapa, a empresa sem localização **não ganha pin falso** (um pin em Brasília distorceria filtro por região e distância). Ela fica numa caixa "Sem localização" ao lado do mapa, com o mesmo pin em tracejado; ao passar o mouse, o cartão diz "Sem endereço ainda" e oferece **Adicionar CEP** ali mesmo. Digitar o CEP preenche rua, cidade e coordenadas e o pin pula para o lugar certo.
- O usuário pode corrigir o endereço à mão; o que foi corrigido à mão não é sobrescrito por consulta automática.

### 3b. Localização na página da conta
- Nova seção **Localização** em `/app/contas/:id`, ao lado de Sinais, Contatos, Interações, Sequências e Comitê.
- Mostra o endereço completo em linhas (rua e número, bairro, cidade e estado, CEP, país) e um **mini mapa** com o pin da empresa, no mesmo estilo desenhado do mapa geral (Brasil com o estado destacado; o ponto exato vem do endereço).
- Botão **Abrir no mapa**: abre o endereço no Google Maps; menu com Apple Maps e Waze. Links por esquema público de URL (por exemplo `https://www.google.com/maps/search/?api=1&query=…`), sem chave de API e sem carregar mapa de terceiro na tela.
- Sem endereço, a seção oferece completar por CNPJ ou digitar o CEP; não fica vazia nem escondida.

### 4. Mapa
- Brasil por estados, **desenhado à mão** no estilo dos rabiscos do app, com pins agrupados por cidade (um número quando há várias). Clicar abre o cartão da candidata.
- Contornos num arquivo por país, gerados uma vez a partir de dados abertos (IBGE) e simplificados; sem biblioteca de mapa em execução. Outro país = outro arquivo.
- Cores só pelos tokens semânticos do app (monocromático; o pin usa a cor do bot que achou).

### 5. Comitê de compra dentro da Descoberta
- Só **depois** de a empresa estar em Contas (portanto depois do aceite de LGPD), o bot busca decisor, influenciador e campeão, com e-mails e telefones, e grava no comitê que já existe na página da conta. Pessoa entra como "sugerida", como hoje.

### 5b. Aceite do enriquecimento do comitê
- Antes de buscar pessoas (decisor, influenciador, campeão, com e-mail e telefone), um **segundo pop-up**, separado do aceite de enviar para Contas: o usuário declara que responde pelo tratamento desses dados pessoais e que a Althius é apenas o canal.
- Também com **"Concordar e não mostrar mais"**, registrado por usuário, workspace, versão do termo e data. Mudou a versão, volta a aparecer. Cada aceite vale para o seu tipo; aceitar um não dispensa o outro.
- Depois do aceite o botão busca direto; a estimativa de créditos continua visível no botão, sem outro pop-up.

## Créditos

Preço atual (`PLATFORM_ACTION_CREDITS`): empresa 3, pessoa 3, e-mail 6, fonte de sinal 1. Padrão do workspace: 100 por mês.

Recomendação: **não subir o padrão global**; subir por contrato. Hoje o operador já muda o saldo mensal e dá créditos avulsos por organização em `/admin/intelligence`. A lógica proposta, sem tabela nova de contratos: (1) o saldo mensal da organização passa a ser o **valor do contrato** (o padrão de 100 vale só para quem não tem contrato); (2) a tela do operador ganha **faixas prontas** (por exemplo Piloto, Padrão, Ampliado) que só preenchem o saldo mensal, e cada mudança fica no diário com motivo e data; (3) créditos avulsos continuam para recargas e cortesias. Os valores das faixas dependem da margem (ver abaixo). Listar candidatas custa pouco ou nada (só a busca); o que se cobra é enriquecer empresa, achar pessoas e e-mails. Mostrar a estimativa antes e parar no teto. Os conectores do usuário (Apify, Apollo, Hunter via Composio) são a opção "usar minha conexão", sem créditos. Os preços reais saem do custo medido da Treg mais a margem; hoje a margem em reais ainda não foi definida (ver `business-model.md`).

## LGPD (resumo; a redação final é dos advogados do Kauê)

- O pop-up registra: usuário, workspace, versão do termo e data. Mudou a versão do termo, o pop-up volta. "Concordar e não mostrar mais" vale por usuário e por versão.
- Texto do termo: o usuário declara ser o controlador, ter base legal para tratar os dados que importa (por exemplo legítimo interesse, com a avaliação documentada por ele), aceitar responder por isso e reconhecer a Althius como canal/operador que trata os dados sob as instruções dele.
- Contrato e termos de uso trazem a mesma alocação de responsabilidade e o direito de regresso.
- Produto oferece canal para o titular pedir remoção e lista "não contatar" por workspace.
- **Limite honesto:** o aceite e as cláusulas organizam a responsabilidade entre Althius e cliente, mas **não afastam** a responsabilidade solidária perante o titular nem as obrigações próprias do operador. Por isso a etapa de candidatas não guarda dado de pessoa.

## Workspaces, times e donos de conta

O que já existe: **Organização** (o contrato; guarda os créditos) → **Workspace** (`Space`, uma organização pode ter vários) → **Membros** do workspace com papel (`SpaceMember.role`), convite por e-mail e contagem de assentos. Cada pessoa tem seus bots e suas contas remetentes (o WhatsApp e o LinkedIn conectados são da pessoa).

### Contrato e créditos
- O contrato é a organização. O operador (você) abre a organização e o workspace e define o saldo mensal na tela `/admin/intelligence`, **sem editar código**. Hoje a tela já muda o saldo mensal e dá créditos avulsos; as faixas prontas e o diário de mudanças entram na fase 6.
- Os créditos são **do workspace/organização, compartilhados pelo time**. Teto opcional por pessoa (por mês) para ninguém gastar tudo; sem teto por padrão. Decisão sua: pool único (recomendado) ou crédito por pessoa.

### Dono da conta
- Toda conta (e candidata aceita) tem **um dono**: quem a trouxe primeiro. Todos do workspace veem; **só o dono (ou administrador) cria e aprova sequência e trabalha a conta**. A mesma empresa achada por outro membro depois aparece como "já é de Fulano", sem duplicar, por CNPJ raiz e domínio.
- O dono pode **transferir** a conta para um colega; o histórico fica registrado. Sequência em andamento passa a ser do novo dono (precisa reaprovar se o remetente muda de WhatsApp).
- Hoje a conta só guarda quem a criou; o dono é um campo novo, preenchido com o criador nas contas existentes.

### Volume
- Os limites de envio já são **por conta conectada** (WhatsApp, LinkedIn, e-mail de cada pessoa). Mais pessoas com número próprio = mais envios por dia, e cada sequência usa o WhatsApp do seu dono. Nada novo a construir aqui além de mostrar no painel o limite de cada conta.

### Convites e chat do time
- Convite por e-mail ao workspace já existe; precisa ser conferido ponta a ponta com papéis (dono do contrato, administrador, membro) e o limite de assentos do contrato.
- Conversa de equipe com o bot no mesmo chat: o app já permite; só falta decidir como aparece para o time (fase própria, depois da Descoberta).

## Fases sugeridas

1. Localização na conta (endereço completo, coordenadas, seção na página da conta com mini mapa e "Abrir no mapa"), completar por CNPJ/CEP; filtro por estado.
2. Rodadas e candidatas (sem mapa): tabela, enviar/descartar/excluir, exclusão por CNPJ raiz, pop-up de aceite com registro.
3. Mapa desenhado do Brasil com pins agrupados.
4. Provedor de descoberta neutro (Treg) com custo por execução e teto; conectores do usuário como alternativa.
5. Comitê de compra por bot dentro da Descoberta, em créditos, com o segundo aceite.
6. Faixas de contrato na tela do operador, com diário de mudanças e teto opcional por pessoa.
7. Dono da conta (campo, regra de "já é de Fulano", transferência) e permissões das sequências por dono.
8. Convites e papéis ponta a ponta, assentos do contrato e conversa de equipe com o bot.

## Em aberto

- Margem e valor do crédito em reais (decisão do Kauê).
- Chave da Treg do operador no ambiente (o Kauê coloca, fora do chat).
- Redação final do termo de LGPD pelos advogados.
- Se a "exclusão" deve poder ser desfeita pelo usuário (sugestão: sim, numa lista de exclusões).

## Estado da construção

- **Fase 1 (feita):** localização na conta, mini mapa e "Abrir no mapa".
- **Fase 2 (feita):** aba Descoberta com candidatas (só dados de empresa), enviar para Contas, descartar, excluir (empresa e filiais pela raiz do CNPJ, ou pelo site) e permitir de novo; ferramenta `discovery_propose` para os bots; aceite do termo registrado a cada concordância (usuário, workspace, versão, data, contagem), exigido também no servidor. "Concordar" cobre só a ação em curso (10 minutos); "Não mostrar de novo" vale até a versão do termo mudar. **A configuração de rodadas (frequência, teto, critérios) ficou para a fase 4**, junto com o provedor que de fato executa a busca; até lá as candidatas vêm dos bots ou são digitadas.
- **Termo de LGPD:** o texto do pop-up é provisório e precisa da revisão dos advogados do Kauê antes de ir a produção; mudar a redação exige subir `LGPD_TERM_VERSION`.
- **Fase 4 (feita, antes do mapa):** buscas (rodadas) na aba Descoberta: criar com descrição, estado e cidade, frequência (só quando pedir, 1x ou 2x ao dia) e quantidade por execução; ligar e desligar; executar agora; estado da última execução. O worker pega as rodadas vencidas (com trava no Postgres, uma instância por rodada), cobra 3 créditos por execução (`discovery.search`), busca pelo serviço de dados do operador, guarda só as empresas novas como candidatas e devolve os créditos quando nada vem. Rodada rascunhada por bot nasce desligada e manual. **Não verificado com a chave real:** o formato das linhas devolvidas varia por fonte; o leitor tenta os nomes de campo comuns, e a primeira execução com a chave da Treg mostra se algum campo precisa de ajuste. O serviço não filtra por estado ou cidade, então o lugar vai no texto da busca e o resultado é filtrado depois (empresa sem lugar informado é mantida).
- **Fase 3 (mapa geral) e comitê (fase 5):** pendentes.
- **Sinais e Descoberta (feito):** cada sinal do catálogo tem `uso` (acompanhar, descobrir ou ambos); a tela Sinais mostra os de acompanhar e ambos, a Descoberta só os que já têm receita de busca (hoje: vagas abertas). A busca por sinal procura vagas pelos cargos do nicho (`blitzapi.jobs.search`, documentada no catálogo da Treg; **a cobertura do Brasil e o formato real da resposta não foram verificados com chave real**) e guarda a vaga como evidência (título e link, nunca o texto). Enviar para Contas leva o sinal junto; empresa que já é conta recebe o sinal em vez de virar candidata. Notícias não entraram: ligar uma notícia a uma empresa exige extrair o nome da empresa do texto, que é trabalho para o agente. A busca de vagas da Treg que aceita só nome/domínio (`treg.companies.jobs.search`) é por empresa e não serve para descobrir.
- **Execução pelo bot (feito):** a tela não executa mais a busca. "Executar com…" entrega a busca a um bot, que lista o que uma execução custa e quantas empresas guarda, e a pessoa aprova num cartão a cada vez; os números do cartão são conferidos no servidor. Busca automática (1x ou 2x ao dia) mostra "cerca de N créditos por dia" onde é ligada.
- **Mapa (feito):** um pin por empresa na cidade (ou no ponto exato do CEP), cartão da empresa ao passar o mouse (logo, nome, site, cidade, segmento, sinal), clique abre a empresa; estados sombreados pela quantidade; sem localização numa lista sob o mapa. Coordenadas das cidades: dados abertos (kelvins/municipios-brasileiros, MIT, a partir do IBGE).
- **Catálogo enxuto por vertical:** só a marcação de `uso` foi feita. A reescrita do catálogo por vertical (5 a 8 gatilhos por nicho, com a razão de compra) depende de você validar a lista e escolher o vertical do workspace; ver a conversa de 2026-11-07.
