# O campo de mensagem

O campo de mensagem, embaixo da conversa, é onde você pede, anexa, marca pessoas e ajusta como o bot trabalha. Quase tudo que você precisa está nele.

## Enviar uma mensagem

Escreva e toque em **Enviar**. No computador, **Enter** envia e **Shift + Enter** quebra a linha. No celular e em telas de toque, Enter quebra a linha e o envio é pelo botão. Para trocar esse comportamento, use **Enviar com Enter**, em **Configurações → Geral → Avançado**.

Enquanto o bot responde, o botão vira **Parar**. Use para interromper uma resposta ou uma tarefa em andamento.

> **Respostas em tempo real.** A opção **Transmitir respostas**, também em **Configurações → Geral → Avançado**, controla se a resposta aparece aos poucos, enquanto o bot escreve, ou só quando termina.

## Anexar arquivos

Toque em **Escolher arquivo**, ou arraste e solte arquivos no campo. Também funciona colar uma imagem.

- Por padrão, até **4 arquivos** por mensagem e **10 MB** cada. O administrador do servidor pode mudar esses limites.
- Arquivos de tipos que o app não aceita aparecem como *Tipo de arquivo não suportado*.
- Se o modelo do bot não lê imagens, o app avisa e oferece **Enviar como arquivo**: o bot pode usar o arquivo, mas não verá a imagem.

Os arquivos que o bot cria aparecem na conversa como cartões, com **Baixar** e **Pré-visualizar**.

## Marcar com @

Digite `@` (ou toque em **Marcar**) para abrir a lista de menções. Você pode marcar:

| O que | Para que serve |
| --- | --- |
| **Um bot** | Em um grupo, chama o bot para a conversa. |
| **Uma pessoa** | Avisa a pessoa do espaço, com notificação. |
| **@everyone** | Avisa todas as pessoas do grupo. |
| **Um grupo** | Aponta um grupo para o bot considerar. |
| **Uma rotina** | Aponta uma rotina para o bot considerar. |
| **Um aplicativo conectado** | Diz ao bot qual conexão usar (por exemplo, qual conta de e-mail). |
| **Uma empresa ou um contato** | Traz os dados da conta e da pessoa para a conversa, para o bot responder sobre elas. |

Use as setas do teclado para escolher e Enter para confirmar.

## Chamar uma habilidade com /

Digite `/` para ver as habilidades disponíveis, como *preparação de ligação*, *proposta comercial* ou *resposta a objeções*. A escolhida aparece como uma etiqueta no campo. Para tirar, use o **×** na etiqueta, ou apague com Backspace no campo vazio. Veja mais em [Memória, cofre e habilidades](/docs/conversar/memoria).

## Falar em vez de digitar

- **Ditar:** toque no microfone e fale. O texto aparece no campo e o desenho de ondas mostra que está ouvindo. Toque em **Parar o ditado** para terminar.
- **Segure para falar:** segure o botão, fale e solte para enviar. Deslize para cima para travar a gravação. Use **Descartar gravação** para cancelar.

Mais detalhes em [Voz, ditado e chamadas](/docs/conversar/voz).

## Responder a uma mensagem

Passe o mouse sobre uma mensagem (ou toque nela) para ver as ações:

- **Responder**: cita a mensagem. Também dá para selecionar um trecho e tocar em **Responder**.
- **Copiar**
- **Reagir**: coloca uma reação.
- **Marcar como não lida**
- **Falar**: o app lê a mensagem em voz alta.

Para voltar ao assunto, toque na citação e o app leva você até a mensagem original.

O bot também reage. Quando você aprova o que ele propôs com uma resposta curta (*"ok"*, *"pode"*, *"sim"*), ele coloca um 👍 na sua mensagem e já segue com o que foi aprovado.

## Ajustes no próprio campo

Ao lado do campo ficam atalhos para o que muda a execução:

- **O modelo** da conversa, com busca. Se um modelo não lê imagens, aparece *Não pode ler imagens*.
- **Raciocínio**: de **Mínimo** a **Máximo**. Mais raciocínio dá respostas mais cuidadosas e leva mais tempo.
- **Aprovações**: **Padrão**, **Perguntar**, **Auto** ou **Nunca perguntar**, só para esta conversa. Veja [Aprovações](/docs/prospeccao/aprovacoes).

## Quando algo dá errado

Um aviso vermelho aparece acima do campo. Os mais comuns:

- **Conecte um modelo para iniciar uma execução.** Falta conectar um modelo. Toque em **Conectar um modelo**.
- **Substituir chave.** A chave do provedor foi recusada. Cole uma nova.
- **Limite do provedor.** O provedor pediu para esperar, ou a chave atingiu o limite de gasto. O aviso diz quando renova.

Toque em **Detalhes** para ver a causa e em **Dispensar erro** para fechar. Há uma lista maior em [Problemas comuns](/docs/ajuda/problemas).
