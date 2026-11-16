# Contas remetentes e CRM

Esta página mostra **de onde saem** os e-mails e as mensagens das sequências, e como levar o que você construiu no Althius para o seu CRM.

## Contas remetentes

Uma **conta remetente** é a conta de e-mail, WhatsApp ou LinkedIn **de uma pessoa** usada para enviar. O Althius envia **pela sua conta**, em seu nome, e não por uma conta genérica. Cada pessoa da equipe conecta a própria, e uma sequência só pode ser iniciada pelo responsável da conta.

O painel **Contas remetentes** fica no alto de **Sequências**. Cada canal mostra:

| Estado | O que significa |
| --- | --- |
| **Conectado** | Pronta para enviar. |
| **Conectando** | Terminando a conexão. |
| **Precisa de atenção** | A conexão caiu (por exemplo, você trocou a senha). **Reconecte** para a sequência voltar a enviar. |

### E-mail

Conecte o Gmail (ou outro provedor suportado) com **Conectar** e autorize o acesso. As mensagens saem da sua caixa de saída.

### WhatsApp e LinkedIn

Toque em **Conectar**. No WhatsApp, você lê um **QR code** com o celular. No LinkedIn, entra com o seu login.

> **Esta conexão não é oficial.** A rede pode limitar ou bloquear contas que enviam mensagens automáticas ou muitas de uma vez. Você usa por sua conta e risco, e o Althius não se responsabiliza por bloqueios. Para o WhatsApp, leia o QR com um **número separado**, que não seja o seu pessoal. Se aparecer *"Este número já é o WhatsApp pessoal de alguém aqui"*, use outro.

Para continuar, toque em **Entendi, quero conectar** depois de ler o aviso.

### Perdeu a conexão

Quando uma conta remetente cai, o Althius **pausa** as sequências que dependem dela e mostra o motivo. Reconectar basta para retomar.

### Desconectar

**Desconectar** remove a conta. As sequências que usavam essa conta ficam pausadas até você escolher outra.

## CRM

O Althius se conecta ao **HubSpot**, **Pipedrive** e **Salesforce**. Conecte pelo menu da conta, em **Conectar aplicativos** (veja [Aplicativos](/docs/conexoes/aplicativos)). Depois:

- **Enviar ao CRM** (na conta ou em lote): cria a empresa, os contatos e uma **nota com os sinais**. A conta passa a **No CRM**.
- **Importar do CRM** (em Contas): traz as empresas que você já tem.
- **Marcar como no CRM**: use quando você já cadastrou à mão.
- **Verificar no CRM**: confere se a empresa já existe lá.
- **Ler de novo as observações do CRM**: atualiza as notas na conta.

Se não há CRM conectado, o app avisa *"Nenhum CRM conectado. Conecte HubSpot, Pipedrive ou Salesforce antes."*

> **Quem controla o CRM.** As ações no CRM acontecem na **sua** conta e passam pelas suas [regras de aprovação](/docs/prospeccao/aprovacoes). O Althius só escreve o que você autorizou.

## Dados de contato de cada contato

Um contato pode ter **vários** e-mails, telefones e perfis. Ao enviar um passo, o app usa o endereço certo para o canal. Se o contato **não tem endereço** para aquele canal, o passo mostra o aviso e espera. Veja [Contas e Contatos](/docs/prospeccao/contas).
