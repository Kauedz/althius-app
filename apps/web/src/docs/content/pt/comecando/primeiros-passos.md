# Primeiros passos

Em poucos minutos você sai da conta recém-criada para o primeiro bot respondendo. Este roteiro mostra cada passo e o que fazer se algo não aparecer como descrito.

## Entrar ou criar a conta

Abra o endereço do seu Althius e escolha uma das formas de entrar:

- **E-mail e senha.** Na primeira vez, toque em **Criar Conta**, informe nome, e-mail e uma senha.
- **Entrar com código.** O app envia um código para o seu e-mail e você digita na tela, sem usar senha.
- **Chave de acesso.** Se você já cadastrou uma, toque em **Entrar com chave de acesso** e confirme com a biometria do aparelho.
- **Entrar com um serviço da sua empresa (SSO).** Quando o administrador ligou essa opção, aparece o botão **Continuar com…**.

> **Cadastro fechado.** Em muitos servidores só entram pessoas aprovadas. Se aparecer *O cadastro está fechado*, peça ao administrador para adicionar o seu e-mail à lista de acesso. Se aparecer *Você está na lista de espera*, o seu pedido está registrado e falta alguém aprovar.

**Convite por link ou e-mail.** Se alguém da sua equipe convidou você, abra o link do convite. Você entra direto no espaço dele, sem precisar de uma nova conta de empresa.

**Esqueceu a senha?** Na tela de entrada, toque em **Esqueceu a senha?**, informe o e-mail e use o link que chegar. Por segurança, a mensagem é a mesma exista ou não uma conta com aquele e-mail.

## O roteiro da primeira vez

Na primeira entrada, o Althius faz algumas perguntas rápidas. Todas ajudam o Orbe a conhecer você, e as opcionais podem ser puladas.

1. **Sobre você.** Como vai usar o Althius (trabalho, pessoal ou ambos), o tamanho da equipe, como nos conheceu e em que você mais quer ajuda.
2. **Conectar um modelo de IA.** Os bots precisam de um modelo para pensar. Veja a próxima seção.
3. **Seu negócio.** *O que você vende?*, *Quem compra?* e o estado em que você atua (ou *Brasil todo*). Isso guia a pesquisa de empresas.
4. **Seu primeiro bot.** O Althius cria o **Orbe**, seu bot principal, e abre a conversa.

## Conectar um modelo de IA

O modelo é o "cérebro" do bot. Há três caminhos:

| Opção | Quando usar |
| --- | --- |
| **Créditos do Althius** | O mais simples: você paga pelo uso dentro do Althius, sem criar conta em outro serviço. |
| **Sua assinatura** (ChatGPT ou Claude) | Você já paga uma assinatura e quer usá-la. O app abre um login seguro no site do serviço. |
| **Sua chave de API** (OpenAI, Anthropic, OpenRouter, Ollama Cloud ou um servidor compatível com OpenAI) | Você quer controle total do custo e do modelo. Cole a chave e use **Testar conexão**. |

Se você escolher uma chave de API, o app confere a conexão antes de salvar e avisa se a chave foi recusada, se o servidor está fora do ar ou se o modelo não existe na lista. As credenciais são guardadas cifradas e nunca são enviadas ao modelo.

> **Sem modelo, o bot não responde.** Se esquecer esse passo, o campo de mensagem mostra **Conecte um modelo para iniciar uma execução**. Você conecta a qualquer hora em **Configurações → Modelos**.

## Sua primeira conversa

Escreva no campo de mensagem do Orbe, em português mesmo. Alguns pedidos que funcionam bem:

- *"Pesquise 5 empresas de logística em Santa Catarina e cadastre."*
- *"Monte o comitê de compra da empresa X."*
- *"Escreva um e-mail curto para o diretor comercial da empresa Y."*
- *"Todo dia útil de manhã, resuma os sinais novos das minhas contas quentes."*

O bot mostra o que está fazendo (por exemplo *Procurando empresas…* ou *Montando o comitê de compras…*). Quando precisar de você, ele pergunta ou pede uma aprovação.

## Convidar a equipe

Quando estiver pronto, convide as pessoas em **Configurações → Espaço → Membros e convites**. Os detalhes estão em [Espaços, membros e convites](/docs/equipe/espacos).

## O que fazer em seguida

- Aprenda a usar o [campo de mensagem](/docs/conversar/mensagem).
- Veja como o Althius guarda o que o bot aprende em [Memória, cofre e habilidades](/docs/conversar/memoria).
- Conecte os apps que você usa em [Aplicativos](/docs/conexoes/aplicativos).
