# O computador do bot

O **computador** é onde o bot faz o que não tem ferramenta pronta: abrir um navegador, entrar em um site, preencher formulários, rodar comandos, criar arquivos. É um **computador Linux isolado**, com área de trabalho, navegador, terminal e arquivos, que existe só para você.

> **Sem computador, o bot continua útil.** Ele ainda conversa, pesquisa, usa seus aplicativos conectados e cadastra contas. O que ele **não consegue** é abrir um navegador ou trabalhar com arquivos.

## Como funciona

- **Um por pessoa, por espaço.** Seus bots **compartilham** o mesmo computador, cada um na **sua própria tela**. Os sites em que você entra continuam logados, mesmo depois de reiniciar.
- **Só seu.** Outras pessoas do espaço, e de outros espaços, **não veem** os seus arquivos, a sua tela nem os seus logins.
- **Computador privado.** Se um bot precisa de um computador só dele (arquivos e navegador separados dos outros), ligue a opção no painel do bot, em **Computador**.
- **Dorme sozinho.** Depois de alguns minutos sem atividade, o computador **dorme** e acorda quando um bot precisa. Os arquivos continuam onde estão.

## Estados

| Estado | O que significa |
| --- | --- |
| **Ativo** | Ligado e em uso. |
| **Em repouso** | Dormindo. Abra para despertar. |
| **Iniciando** | Acordando. Leva alguns segundos. |
| **Desligado** | Parado. Liga de novo quando um bot precisa. |
| **Precisa de recuperação** | Algo deu errado. Veja a seção de manutenção abaixo. |

## Ver a tela do bot

Abra o **Computador** do bot (no painel do bot, ou pelo botão na conversa). A **Tela do bot** mostra a área de trabalho ao vivo. Use **Abrir em janela cheia** para ver maior. Se estiver dormindo, aparece *"O computador está dormindo"* com **Iniciar**.

### Assumir o controle

Às vezes o bot precisa de você: um login com código, um captcha, uma decisão. Nesses casos, a conversa mostra **Precisa de você**.

1. Toque em **Assumir o controle**. Aparece *"Você tem o controle"*.
2. Faça o que for preciso na tela (clique, digite, entre).
3. Quando terminar, toque em **Eu terminei** para o bot continuar, ou **Liberar o controle**. **Pular** manda o bot seguir sem isso.

Você pode **parar** o computador a qualquer momento.

## Ensinar uma tarefa

Para tarefas que se repetem, ensine o bot **mostrando**:

1. Escolha **Ensinar uma tarefa** e descreva o **resultado** que vai demonstrar (por exemplo, *"Exporte a lista desta semana do CRM e solte na pasta compartilhada"*).
2. Toque em **Começar a gravar** e faça a tarefa na tela. O bot **observa, sem agir**.
3. **Senhas:** use a **Entrada protegida**, que digita sem gravar o valor.
4. Toque em **Parar de ensinar**.

O bot transforma o que viu em uma **habilidade de rascunho**, com **Quando usar**, **Entradas**, **Passos**, **Como verificar**, **Tratamento de falhas** e **Limites de aprovação**. Revise e toque em **Salvar**. Depois você pode **Adicionar à rotina**. Veja [Memória, cofre e habilidades](/docs/conversar/memoria).

## Manutenção

No menu **Mais ações do computador**:

| Ação | O que faz |
| --- | --- |
| **Parar computador** | Desliga agora. Liga de novo quando precisar. |
| **Atualizar computador** | Salva o espaço de trabalho e instala o software atual. |
| **Redefinir computador** | Recria o computador e restaura o último espaço de trabalho salvo. **O trabalho não salvo é perdido.** |
| **Recuperar computador** | Recria um computador que não funciona, restaurando o último espaço de trabalho salvo. |

O app mostra o progresso e você pode **Continuar em segundo plano**.

## Onde ele roda

Em **Configurações → Computador** você vê **onde** os bots rodam:

- **Computador na nuvem:** um computador Linux privado, no servidor do Althius. É o modo normal.
- **Este computador:** os bots usam o computador onde o app está instalado (disponível no aplicativo de desktop). Eles executam comandos e salvam arquivos na sua pasta pessoal, **sem perguntar**. Evite em servidores compartilhados ou públicos.
- **Sem computador:** desliga o recurso.

Se a tela diz *"Os computadores estão desligados neste servidor"*, quem administra o servidor precisa ligá-los. O botão **Copiar exemplo de .env** traz as linhas necessárias.

## Dicas e cuidados

- O computador tem acesso à internet. Dê ao bot instruções claras sobre o que **não** fazer.
- Para entrar em um site, abra a tela e faça o login você mesmo uma vez. O login fica salvo.
- Se o bot trava, use **Parar computador** e peça de novo.
