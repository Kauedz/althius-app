# Sequências

Uma **sequência** é uma cadência de contato com uma conta: vários passos, em dias diferentes, por **e-mail**, **LinkedIn** e **WhatsApp**. O bot escreve a proposta, **você aprova uma vez** e o Althius cuida dos envios nos horários certos.

Abra **Sequências** na barra lateral.

## O ciclo de uma sequência

| Estado | O que significa |
| --- | --- |
| **Proposta** | O bot montou e está esperando a sua aprovação. Nada foi enviado. |
| **Ativo** | Aprovada e enviando conforme o calendário. |
| **Pausado** | Parada. Pode voltar com **Retomar**. |
| **Encerrada** | Terminou: acabaram os passos, ou a conta virou reunião. |
| **Rejeitado** | Você recusou a proposta. |

Pausas e encerramentos automáticos mostram o motivo:

- **O contato respondeu:** qualquer resposta da conta **pausa a sequência inteira** para análise humana, para ninguém receber uma cobrança depois de responder.
- **Reunião marcada:** a sequência termina.
- **A conta está arquivada:** pausa.
- **A conta remetente precisa de atenção:** a conta de onde saem as mensagens perdeu a conexão. Reconecte para seguir.

## Criar uma sequência

Há dois caminhos:

1. **Peça ao bot.** Na página da conta, use **Propor uma sequência**, ou escreva *"Monte uma sequência de abordagem para a empresa X"*. O bot escreve os passos e deixa em **Proposta**.
2. **Crie à mão.** Em **Nova sequência**, informe o **Nome**, a **Conta**, o **Canal** e a primeira mensagem (**Assunto** e **Mensagem** para e-mail, **Título** e **Mensagem** nos outros canais).

## Os passos

Cada passo tem:

- **Canal**: **E-mail**, **LinkedIn** ou **WhatsApp**. No LinkedIn você escolhe o tipo: **Pedido de conexão**, **Pedido de conexão com nota** ou **Mensagem**.
- **Contato**: para quem o passo vai. Cada passo pode ir para uma pessoa diferente da conta.
- **Conta remetente**: de onde sai a mensagem.
- **Texto**: o que será enviado.
- **Espera**: *"N dias úteis depois do passo anterior"*. As esperas contam em **dias úteis** (D+N), e o horário exato de cada passo é definido na aprovação.

Use **Adicionar passo**, as setas para mudar a ordem e **Excluir passo**. Um passo **já enviado não pode ser editado**.

### Variáveis

O texto aceita variáveis entre chaves duplas (`{{...}}`), que o app preenche com os dados do contato. Se faltar um valor, o passo fica retido e o app avisa (*"Falta um valor para …"*) em vez de enviar uma mensagem quebrada. Preencha o dado ou edite o passo.

### Pré-visualização

Ao lado do editor, **Como chega** mostra como a mensagem aparece na caixa de entrada ou no LinkedIn, para você ver o assunto, a nota e o tamanho.

## Aprovar

Abra a sequência e toque em **Aprovar**. **Uma pessoa aprova a sequência inteira uma única vez.** O horário de cada passo é definido na aprovação. As ações possíveis:

| Ação | Quando |
| --- | --- |
| **Aprovar** | A proposta está boa. |
| **Rejeitar** | Não quer enviar. |
| **Editar passos** | Ajustar antes de aprovar. |
| **Pausar** / **Retomar** | Parar e voltar. |
| **Encerrar** | Terminar de vez. |
| **Excluir** / **Apagar de vez** | Remover a sequência. |

As propostas dos bots também aparecem em **Aprovações**. Veja [Aprovações](/docs/prospeccao/aprovacoes).

## Horários e limites

Em **Horários** você define quando os envios saem:

- **Janela de envio** (**De** … **Até**).
- **Limite diário** de envios, e **minutos entre envios**.
- **Fuso horário**.
- **Enviar em feriados**, para escolher se os feriados entram no calendário de envios.

Um passo que cairia fora da janela, em um feriado ou além do limite é **remarcado** automaticamente, e a tela mostra o motivo (*"Remarcado por causa de um feriado"*, *"Remarcado: o limite diário foi atingido"*). A **Agenda** lista os próximos envios.

## Contas remetentes

As mensagens saem das **suas** contas: o e-mail pelo Gmail ou outro conectado, o WhatsApp lendo um código e o LinkedIn com o seu login. No alto de **Sequências**, o painel **Contas remetentes** mostra cada uma como **Conectado**, **Conectando** ou **Precisa de atenção**, com **Conectar**, **Reconectar** e **Desconectar**. Cada pessoa envia pela própria conta. Veja [Contas remetentes e CRM](/docs/conexoes/remetentes).

> **Atenção com WhatsApp e LinkedIn.** Essas conexões **não são oficiais**. As redes podem limitar ou bloquear contas que enviam mensagens automáticas ou muitas de uma vez. Use um número separado para o WhatsApp dos bots, comece devagar e use por sua conta e risco.

## Enviar à mão

Qualquer passo pode ser enviado manualmente: **Abrir no seu app de e-mail**, **Abrir o WhatsApp** ou **Abrir o LinkedIn**. Ao abrir, a mensagem é **copiada**. Depois de enviar, toque em **Marcar como enviado**.

## Acompanhar

A linha do tempo da sequência mostra os passos (*"N de M enviados"*), o próximo envio e o texto de cada um (**Ver mensagem**). A lista de sequências mostra o próximo passo e o número de contatos e passos. As respostas e envios entram na linha do tempo da conta (veja [A página da conta](/docs/prospeccao/conta)).
