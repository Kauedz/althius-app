# Privacidade e seus dados

Esta página explica, sem juridiquês, **onde ficam os seus dados**, **quem vê o quê** e o que é responsabilidade sua.

## Quem vê o quê

| Dado | Quem vê |
| --- | --- |
| Conversas, bots, grupos e memória de um espaço | Só os **membros** daquele espaço. |
| Contas e contatos | Os membros do espaço. Só o **responsável** inicia sequências. |
| Arquivos dos bots | Os membros do espaço. |
| **Computador** do bot (arquivos, tela e logins) | **Só você**. Outras pessoas do espaço não veem. |
| **Cofre da conta** (senhas e chaves) | **Só você**. |
| Conversas e dados dos clientes, para o operador do servidor | **Não visíveis.** O operador vê nomes e saldos, e só lê dados de um espaço se for convidado como membro. |

O banco de dados usa **isolamento por espaço**: uma conta de um espaço não consegue consultar os dados de outro, mesmo por falha de tela.

## Onde os dados ficam

Os seus dados ficam **no servidor do Althius** que você usa. Conversas, contas, contatos, arquivos e memória estão lá. Credenciais (chaves, senhas, tokens) são **cifradas** antes de serem guardadas e **nunca são enviadas ao modelo de IA**: o bot usa a conexão, mas não enxerga o segredo.

## O que sai do servidor

Para o produto funcionar, alguns dados vão a serviços de terceiros que **você** escolheu ou que o Althius usa:

- **O provedor de modelos** (OpenAI, Anthropic, etc.): recebe o texto da conversa para gerar a resposta, conforme a sua conexão e os termos dele.
- **Seus aplicativos conectados** (CRM, e-mail, agenda): recebem o que o bot envia a eles, por ordem sua.
- **Serviços de dados** (para achar empresas, pessoas, e-mails e telefones): recebem o nome da empresa ou da pessoa consultada. O app não mostra o nome do fornecedor.
- **Mensageiros e contas remetentes:** recebem as mensagens que você aprovou.
- **Computador em nuvem de terceiros**, se o seu servidor usa: roda o navegador do bot fora do servidor.

O consentimento para o uso de dados pelo provedor segue o que você aceita ao conectar cada serviço.

## LGPD

Se você usa o Althius com dados de pessoas (contatos, decisores), a lei (**LGPD, Lei 13.709/2018**) se aplica. O papel de cada um:

- **Você (ou a sua empresa) é o controlador:** decide por que e como os dados são usados, e é **responsável por ter base legal** para tratá-los (por exemplo, legítimo interesse bem documentado).
- **O Althius é o operador do canal:** trata os dados **conforme as suas instruções**.

Boas práticas:

- Use os dados só para a finalidade que os justifica (prospecção B2B de pessoas em papel profissional).
- Dê um jeito fácil de **pedir a exclusão** e atenda os pedidos. No Althius, **excluir um contato** apaga o registro, e o histórico de interações com a empresa continua só como histórico da empresa.
- Não use dados sensíveis.
- Para **testes de atendimento** (cliente oculto), faça uma pergunta curta e real por empresa.
- Registre quem acessa os dados na sua equipe, usando os **papéis** do espaço.

O app lembra você disso ao criar contas e ao buscar pessoas.

## Seus controles

- **Exportar dados:** baixe uma cópia das suas conversas, bots e arquivos.
- **Excluir contato, conta ou espaço:** apaga os dados correspondentes.
- **Excluir a sua conta:** apaga tudo, de forma definitiva. Veja [Segurança da conta](/docs/equipe/seguranca).
- **Revogar** o acesso de assistentes externos, de aplicativos e de membros.

## Dúvidas ou incidentes

Para uma falha de segurança, **não abra um chamado público**: fale diretamente com quem administra o seu servidor. A página [Painel do operador](/docs/equipe/operador) explica o papel dele.
