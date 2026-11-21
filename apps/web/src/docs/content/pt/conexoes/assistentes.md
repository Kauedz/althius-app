# Assistentes externos

Você pode deixar o seu assistente de IA favorito, como o **Claude**, o **ChatGPT** ou o **Grok**, **consultar o Althius**. Assim, você pergunta no assistente (*"Quais contas quentes eu tenho esta semana?"*) e ele responde com os seus dados.

> **Somente leitura.** O assistente **lê** as suas contas, anotações, buscas salvas e créditos. **Não altera nada.**

## Conectar

Abra **Conectar aplicativos** e procure **Assistentes**. Escolha o cartão do assistente (**Claude**, **ChatGPT**, **Grok** ou **Grok Bot**) e siga os passos que o app mostra, porque eles variam:

1. **Copie o endereço** que o app mostra.
2. **Abra a página do assistente** onde se adicionam conectores. O app tem o botão **Abrir {assistente}**. No **Grok Bot** não há página: você pede, no próprio chat dele, para adicionar um conector MCP personalizado e cola o endereço.
3. No assistente, escolha *Adicionar conector personalizado* (o nome muda de assistente para assistente), **cole o endereço** e continue.
4. Quando a janela do Althius abrir, **entre com a sua conta** e **escolha o espaço** que o assistente poderá ler. Toque em **Permitir**.

O app mostra **Aguardando você conectar…** até concluir, e depois **Conectado**. Se a lista de conexões não carregar, o app mostra o erro no lugar de ficar esperando: confira a internet e abra o painel de novo.

> **Endereço público.** Se o Althius roda só no seu computador, o endereço não funciona de fora. Os assistentes precisam de um endereço **público**. O app avisa quando for o caso.

## Controlar o acesso

Cada assistente conectado aparece com **Revogar**. Revogar corta o acesso na hora. O assistente só enxerga o **espaço** que você escolheu ao conectar. Se a revogação falhar, o app diz e nada muda: tente de novo.

## Importar a memória do Grok

Os cartões **Grok** e **Grok Bot** têm **Importar memória**. Ela traz para o Althius o que o Grok sabe sobre você e o assistente que você montou lá: instruções, memórias, preferências, habilidades e rotinas.

1. Toque em **Importar memória** e depois em **Copiar prompt do Grok Bot** (o mesmo prompt serve para o Grok).
2. Cole o prompt numa conversa com o Grok. Ele responde com um bloco **JSON**.
3. Cole o JSON no Althius, ou envie o arquivo `.json`.
4. Confira a prévia: desmarque o que não quer trazer e escolha, para cada memória, se ela fica **no bot** ou **no espaço**.
5. Dê um nome e toque em **Criar**.

O bot importado começa parado: as **rotinas** chegam pausadas e os **servidores MCP** esperam a sua aprovação. Senhas e chaves nunca entram na importação.

Se aparecer um erro, ele diz o motivo: JSON incompleto ou fora do formato (peça ao Grok para responder **só** com o bloco), nome já usado no espaço, ou arquivo grande demais.

## O que ele consegue ver

- as **contas** e os **contatos** do espaço;
- as **anotações** e a base de conhecimento;
- as **buscas salvas**;
- o saldo de **créditos**.

Ele **não** envia mensagens, não muda contas e não usa os seus aplicativos conectados.

## Quando usar

Os assistentes externos servem para **consultar e analisar** (*"resuma o funil"*, *"que contas estão paradas?"*). Para **fazer** o trabalho, como pesquisar, escrever e propor sequências, use os bots do Althius.
