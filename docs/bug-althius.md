# Especificação de Correções — Conectores, Enriquecimento, Descoberta/Sinais e Cadências

## 1. Conectores vs. Computador e Encadeamento de Ferramentas

### Comportamento esperado
- **Prioridade para conectores em qualquer integração:** sempre que a tarefa envolver um app externo (Instagram, redes sociais, CRM, agendas, e-mail, armazenamento, etc.):
  1. Se o conector já estiver **conectado**, o bot executa diretamente pelo conector — inclusive encadeando múltiplos conectores na mesma tarefa.
  2. Se existir conector disponível no catálogo mas ainda **não estiver conectado**, o bot sugere primeiro a conexão (exibindo o card/botão para conectar como caminho mais prático).
  3. Somente se o usuário optar por **não conectar** (ou quando a tarefa for pesquisa aberta, manipulação de planilha/arquivo ou site sem conector) o bot recorre ao **Computador**.
- **Arquivos e imagens gerados no chat:** quando um bot gera ou recebe um anexo/arte na conversa e precisa enviá-lo a um conector que exige URL ou arquivo, a plataforma fornece automaticamente uma URL temporária/assinada ou o arquivo diretamente ao conector, sem pedir link público ao usuário.
- **Abstração de provedor e aprovações:** chamadas internas de descoberta de schema (`get tool schemas`) nunca pedem aprovação manual ao usuário, e o nome do provedor intermediário de conectores nunca aparece na interface — toda conexão aparece como nativa do próprio app.

### Comportamento real
- Os bots tentam abrir o **Computador** e pedem login manual no navegador mesmo com o conector já conectado.
- Quando instruídos a usar o conector, exibem cards de aprovação internos (`Revisar antes de ... get tool schemas`), não conseguem encadear ações entre conectores e falham ao publicar imagens anexadas/geradas no chat alegando falta de link público direto.

### Passos para reproduzir
1. Conectar uma conta (ex.: Instagram) nos conectores do workspace.
2. No chat com um bot (`Orbe 2`), pedir para criar uma imagem de teste e publicá-la na conta conectada.
3. Observar que o bot tenta abrir o Computador e pede login no navegador.
4. Responder `"publique pelo conector, não computador"` e observar os pedidos de revisão de `get tool schemas` seguidos da mensagem de que o conector não acessa a arte anexada.

### Quando começou e o que mudou antes
- Sempre existiu desde a implementação inicial do fluxo de conectores e ferramentas dos agentes.

### O que já foi tentado e não funcionou
- Instruir manualmente o bot no prompt (`"publique pelo conector, não computador"`): ele ainda barra na leitura de schemas e na falta de URL acessível para o anexo do chat.

### Critério objetivo de correção
- Pedir a um bot para gerar uma arte e publicar em uma conta conectada conclui a publicação via conector de ponta a ponta sem abrir o Computador, sem pedir link público da imagem, sem pedir aprovação para leitura de schemas e sem exibir nomes de provedores intermediários.
- Para um app suportado ainda desconectado, o bot oferece primeiro o card de conexão e só usa o Computador se o usuário recusar.

---

## 2. Enriquecimento e Busca de Comitê Comprador

### Comportamento esperado
- Ao acionar **"Enriquecer conta"** ou **"Buscar comitê"** (ou pedir no chat), o sistema executa uma cascata completa:
  1. Consulta a base local da Receita Federal e as fontes de inteligência de dados e conectores de enriquecimento configurados para obter site, CNPJ, porte, quadro societário e decisores com e-mail/telefone/LinkedIn.
  2. Se as APIs de enriquecimento retornarem erro ou não encontrarem os decisores da empresa, o bot aciona automaticamente o fallback de busca na web / **Computador** (lendo o site institucional da empresa, páginas públicas e perfis) até identificar e registrar os contatos reais como sugestões no comitê.

### Comportamento real
- As chamadas às fontes de enriquecimento falham ou retornam vazio para qualquer segmentação, e o bot encerra a execução dizendo que não encontrou ninguém — mesmo quando o próprio site da empresa exibe o nome da diretoria.

### Passos para reproduzir
1. Abrir uma conta na página de Contas (aba **Contatos**).
2. Clicar em **"Enriquecer conta"** ou **"Buscar comitê"**.
3. Observar que a execução falha ou retorna sem nenhum contato adicionado ao comitê.

### Quando começou e o que mudou antes
- Sempre existiu desde a criação das ferramentas de comitê e enriquecimento.

### O que já foi tentado e não funcionou
- Alternar provedores/fontes na busca de comitê ou pedir diretamente no chat para enriquecer a empresa.

### Critério objetivo de correção
- Acionar o enriquecimento em uma conta preenche dados da empresa (site, CNPJ, porte) e adiciona decisores reais ao comitê via APIs de dados ou, na ausência de retorno delas, via fallback automático de pesquisa web/Computador no site e páginas públicas da empresa.

---

## 3. Descoberta de Empresas e Sinais com Múltiplos Filtros

### Comportamento esperado
- A busca em **Descoberta** e **Sinais** deve suportar **todas as combinações possíveis de filtros** (CNAE, Porte, UF/Município, Ano/tempo de abertura, Capital social, Simples/MEI e Sinais de compra como vagas, anúncios, avaliações, notícias), além de buscas **somente por Sinais**:
  1. Filtros cadastrais (CNAE, porte, localização, ano de abertura) rodam diretamente sobre a base local completa da Receita Federal (~25 milhões de estabelecimentos ativos) em conjunto com os provedores de descoberta.
  2. Quando combinados com **Sinais** (ou em busca apenas por Sinais), o sistema cruza os candidatos filtrados na base da Receita com os coletores/scrapers (ex.: Apify e buscas web) para validar e anexar os sinais reais com link de evidência.
  3. Nunca responde pedindo ao usuário para remover ou reduzir os filtros quando existem empresas reais no perfil.

### Comportamento real
- Buscar apenas por sinais ou combinar CNAE + Sinal + Porte + Ano de abertura retorna vazio e orienta o usuário a remover/reduzir os filtros; mesmo reduzindo para filtros básicos, a busca falha em entregar empresas filtradas.

### Passos para reproduzir
1. Ir em **Contas → Descoberta** (ou pedir descoberta no chat).
2. Selecionar CNAE + Porte + Ano de abertura + um Sinal (ou buscar apenas por um Sinal).
3. Executar a busca e observar o retorno vazio pedindo redução de filtros.

### Quando começou e o que mudou antes
- Sempre existiu; antes a base local da Receita também estava incompleta (concluída em 16/11/2026 com 25.062.867 estabelecimentos e 23.951.229 empresas), e o pipeline atual exige que um único provedor suporte todos os filtros simultaneamente.

### O que já foi tentado e não funcionou
- Reduzir filtros manualmente conforme sugerido pela interface.

### Critério objetivo de correção
- Executar buscas em Descoberta com qualquer combinação de CNAE + Porte + Localização + Idade da empresa + Sinal (ou somente Sinal) retorna empresas reais aderentes aos filtros, com dados da Receita preenchidos e sinais verificáveis com link.

---

## 4. Cadências / Sequências Inteligentes em Árvore

### Comportamento esperado
- **Validação de canais reais:** a sequência proposta só utiliza canais que os contatos da conta realmente possuem (ex.: nunca cria passos de LinkedIn se não houver contato com URL de LinkedIn; se não houver contatos na conta, orienta ou executa o enriquecimento antes).
- **Inteligência de mercado B2B:** o número de toques, o espaçamento de dias e o texto de cada passo são personalizados conforme o segmento da empresa, cargo do contato, sinais recentes da conta e benchmarks reais de prospecção B2B (evitando templates robóticos e genéricos).
- **Fluxo condicional em árvore (layout lado a lado):**
  - **Esquerda (canvas em árvore):** visualização dos passos com tempo de espera (`1 dia após o início`, `Esperar 2 dias`, etc.), botões `+` entre nós e bifurcações condicionais **`Sim` / `Não`**:
    - *"Aceitou o convite?"* (`Sim: Aceitou o convite` vs. `Não: Não aceitou em X dias`)
    - *"Abriu / Respondeu?"* (quando o contato responde, a sequência pausa para avaliação humana, mas permite **retomar/continuar** pelo ramo correspondente).
  - **Direita (editor do passo selecionado):** seletor de canal e dia, remetente, assunto, corpo da mensagem com suporte a variáveis, *"Testar outra versão"*, *"Reescrever com o Agent"*, *"Histórico de versões"*, desfazer/refazer, *"Descartar"* e *"Salvar template"*.

### Comportamento real
- O bot gera sequências lineares padronizadas, sem considerar o segmento/sinais da conta, inclui canais inexistentes no contato (como LinkedIn sem perfil cadastrado) e encerra definitivamente a sequência em qualquer resposta sem árvore condicional nem opção de continuar o fluxo.

### Passos para reproduzir
1. Abrir uma conta sem contato com LinkedIn (ou sem contatos) e clicar em **"Propor uma sequência"**.
2. Observar que o bot propõe passos lineares genéricos incluindo LinkedIn e sem árvore condicional.

### Quando começou e o que mudou antes
- Sempre existiu desde a primeira versão do módulo de Sequências.

### O que já foi tentado e não funcionou
- Pedir novas propostas de sequência pelo botão padrão da conta.

### Critério objetivo de correção
- Ao propor ou editar uma sequência em uma conta, o sistema monta um fluxo em árvore condicional no layout visual lado a lado (canvas de árvore + editor com reescrita pelo Agent e variáveis), respeitando estritamente os canais disponíveis nos contatos da conta e permitindo bifurcação por aceite de convite / abertura / resposta com retomada do fluxo.
