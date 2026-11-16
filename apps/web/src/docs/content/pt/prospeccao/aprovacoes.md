# Aprovações

O Althius foi feito para os bots **trabalharem por você**, mas sem tomar decisões que você não quer delegar. As **aprovações** são o seu controle: ações que mexem em dados ou falam com terceiros esperam o seu "sim", ou seguem uma regra que você definiu.

## A fila de aprovações

Abra **Aprovações** na barra lateral para ver o que espera você. Hoje, são principalmente as **sequências propostas** pelos bots: cada cartão mostra *"Proposta por {bot}"* e o número de passos. Abra para ler, **aprovar** ou **rejeitar**. Se não há nada, a tela diz *Nada esperando por você*.

Para falar com o bot que fez a proposta, use **Abrir chat com {bot}**.

## Aprovações dentro da conversa

Quando um bot quer fazer algo sensível no meio de uma conversa, aparece um cartão pedindo a sua decisão. Os pedidos mais comuns:

- Enviar uma mensagem de e-mail, WhatsApp ou LinkedIn, ou um convite de conexão no LinkedIn (*"Revisar antes de enviar…"*).
- Abrir um site ou usar uma ferramenta que você ainda não liberou.
- Criar um espaço, ou mudar as instruções do próprio bot.
- Buscar empresas ou pessoas (mostra a reserva de créditos).
- Pedir uma senha, uma chave ou o código de um login.

As respostas possíveis são:

| Botão | O que faz |
| --- | --- |
| **Permitir uma vez** | Libera só esta ação. |
| **Permitir neste chat** | Libera enquanto durar a conversa. |
| **Permitir sempre esta ferramenta** ou **Permitir sempre {site}** | Cria uma regra permanente. |
| **Negar** | Recusa. O bot é avisado. |
| **Editar primeiro** | Muda o texto antes de enviar. |
| **Dispensar** | Fecha sem decidir. |

Cartões respondidos ficam marcados (*Permitido uma vez*, *Negado*, *Respondido*), e o bot continua a partir da decisão. Quando o pedido vai **além do que você pediu**, o cartão destaca isso.

## As regras

Em **Configurações → Aprovações** você escolhe, por ferramenta, o que acontece:

| Modo | O que significa |
| --- | --- |
| **Perguntar** | O bot sempre pede a sua aprovação. |
| **Auto** | Um **modelo de aprovação** decide por você, só pedindo quando duvida. |
| **Nunca perguntar** (**Permitir**) | O bot faz sem perguntar. |
| **Bloquear** | O bot nunca faz. |

Os modos valem por ferramenta e por conversa. Em cada conversa, o campo de mensagem tem um atalho para mudar o modo só ali (**Aprovações: Padrão**, **Perguntar**, **Auto** ou **Nunca perguntar**).

### O modo Auto

Em **Auto**, o **modelo de aprovação** (escolhido em **Configurações → Modelos**) lê o pedido e decide se aprova, usando as regras que você definiu. Se ele não tiver certeza, **pergunta a você**. Se não há modelo de aprovação, o app avisa *"Adicione um modelo em Configurações para usar isto"*. Quando a revisão automática não pode ser feita, aparece *"A revisão automática não pôde ser feita"* e o pedido vem para você.

### Regras personalizadas

Você pode criar regras por **nome da ferramenta**: **Permitir**, **Perguntar** ou **Bloquear**. Antes de salvar, use **Pré-visualização** e **Testar regra** para ver o que mudaria. **Remover** apaga a regra.

### Por espaço

Um espaço pode ter regras próprias. Em **Configurações → Espaço**, **Personalizar** as aprovações, ou **Usar seus padrões** para voltar às da conta. Veja [Espaços, membros e convites](/docs/equipe/espacos).

## O que o Althius nunca faz sozinho

- **Enviar uma sequência sem aprovação.** A sequência inteira exige a sua aprovação, uma única vez.
- **Mensagens que um bot escreve por conta própria** sempre esperam o seu "sim" antes de sair.
- **Gastar créditos além do limite mensal** do espaço.

## Dicas

- Comece com **Perguntar** e, quando confiar em uma ferramenta, passe para **Auto**.
- Use **Bloquear** para o que nunca deve acontecer (por exemplo, enviar mensagens a uma lista de contatos).
- Revise as regras de tempos em tempos, em **Configurações → Aprovações**.
