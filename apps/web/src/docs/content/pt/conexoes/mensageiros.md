# Mensageiros

Você não precisa abrir o Althius para falar com os bots. Pelos **mensageiros** conectados (Telegram, WhatsApp e Slack), a conversa continua no aplicativo que você já usa, e o bot responde ali.

Abra em **Configurações → Mensageiros**.

## Como funciona

Cada mensageiro é ligado a **um bot**: quando você escreve no Telegram, é com aquele bot que fala. Ao ligar, o app avisa se o bot escolhido já conversa por outro mensageiro (*"Este bot já conversa com você em outro app de mensagens"*), e você escolhe outro bot ou desconecta lá.

## Telegram

1. No Telegram, converse com o **@BotFather** e crie um bot. Ele entrega um token.
2. Em **Mensageiros → Telegram**, escolha o **Bot** do Althius e cole o **Token do bot**.
3. Toque em **Conectar**. Se o Telegram recusar, aparece *"O Telegram não aceitou este token"*.
4. Em **Vincular mensagens diretas**, o app gera um **código**. Envie o código para o bot no Telegram **em até 10 minutos** (ou escaneie o QR code). Aparece *"Vinculado. Agora é só conversar com …"*.

### Telegram do próprio espaço

O Dono do espaço pode usar um bot do Telegram só do espaço: crie o bot no **@BotFather**, abra **Mensageiros → Telegram do espaço**, cole o token e toque em **Conectar**. O token fica guardado no cofre e ninguém consegue vê-lo depois. Em seguida, o bot aparece na lista como **Telegram do espaço** e cada pessoa vincula a conversa com um código, como acima. Só pessoas deste espaço conseguem se vincular a ele.

## WhatsApp

1. Em **Mensageiros → WhatsApp**, toque em **Conectar**.
2. Leia o **QR code** com o WhatsApp do número para onde as pessoas vão escrever.
3. Vincule as conversas com um código, como no Telegram.

> **Use um número separado.** A conexão **não é oficial** e o WhatsApp pode **bloquear o número**. Não use o seu número pessoal nem o de clientes importantes. O app também avisa se o número já é o WhatsApp pessoal de alguém do espaço.

O mesmo painel permite **Trocar o número dos bots**.

## Slack

Em **Mensageiros → Slack**, toque em **Adicionar workspace**, autorize o Althius no Slack e escolha o bot. Depois, converse com o bot por mensagem direta ou convide-o a um canal.

## Pedidos de acesso

Quando uma pessoa nova escreve para o bot, o pedido aparece em **Solicitações**, com **Aprovar** e **Recusar**. Isso evita que desconhecidos usem o seu bot. Pessoas já vinculadas ficam em **Conversas**, e você pode **Revogar** o acesso de qualquer uma.

## Grupos e salas

Os bots também podem participar de grupos e canais. Em **Conversa externa**, configurado no grupo, você escolhe se o bot fica **Ouvindo**, em **Somente menções** ou **Ignorar**. Veja [Grupos com pessoas e bots](/docs/conversar/grupos).

## Dicas

- Para respostas importantes, vale pedir ao bot que **confirme** antes de agir. Mensagens vindas de fora passam pelas mesmas [aprovações](/docs/prospeccao/aprovacoes).
- Se o mensageiro mostra **Não configurado neste servidor**, o administrador ainda não ligou aquele canal.
- Se aparece **Não conectado**, refaça a conexão com **Conectar**.
