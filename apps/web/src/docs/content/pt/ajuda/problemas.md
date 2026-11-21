# Problemas comuns

Mensagens que você pode encontrar, o que elas querem dizer e o que fazer. Se o seu caso não está aqui, veja as [perguntas frequentes](/docs/ajuda/faq) ou fale com quem administra o seu servidor.

## Entrada e conta

| Mensagem | O que fazer |
| --- | --- |
| **O cadastro está fechado** / **Este e-mail não tem permissão para se cadastrar** | O servidor só aceita e-mails aprovados. Peça ao administrador para incluir o seu e-mail ou o domínio da empresa. |
| **Você está na lista de espera** | O pedido foi registrado. Falta alguém aprovar. |
| **É necessário verificar o e-mail** | Abra o e-mail de confirmação (olhe o spam) e use o link. |
| **E-mail ou senha inválidos** | Confira os dados. Use **Esqueceu a senha?** se precisar. |
| **Código inválido** | O código expira. Peça outro (**Solicite um novo código**). |
| **Não é possível acessar o servidor** / **Reconectando** | Sem internet ou o servidor está fora do ar. O app tenta de novo sozinho, e você pode usar **Nova tentativa agora**. |
| **Entre novamente** | A sessão expirou. Entre de novo. |

## O bot não responde

| Sintoma | Causa provável e solução |
| --- | --- |
| **Conecte um modelo para iniciar uma execução** | Falta modelo. Conecte em **Configurações → Modelos** ou escolha créditos em **Cobrança**. |
| **{provedor} rejeitou a chave de API** | A chave está errada, revogada ou sem permissão. Cole uma nova (**Substituir chave**) e use **Testar chave de API**. |
| **{provedor} atingiu o limite…** (diário, semanal, mensal, de crédito) | O limite de gasto da sua chave acabou. A mensagem diz quando renova. Aumente o limite no provedor ou use outro modelo. |
| **{provedor} está sobrecarregado** / **limitando as solicitações** | Espere um instante e tente de novo. Um **modelo alternativo** ajuda nesses casos. |
| **{provedor} demorou demais para responder** | Tente de novo. Se repetir, troque de modelo. |
| **Esta conversa é longa demais para o modelo** | Inicie uma conversa nova ou encurte a mensagem. Tentar de novo não resolve. |
| **Este modelo não consegue ler imagens** | Escolha um modelo que aceite imagens ou use **Enviar como arquivo**. |
| **O modelo retornou uma resposta inutilizável** | Tente de novo. Se continuar, mude o modelo. |
| O bot fica em **Aguardando na fila…** | O servidor está ocupado. Espere um pouco. Se persistir, fale com o administrador. |
| O bot parou em **Precisa de você** | Ele espera uma aprovação, uma resposta ou que você assuma a tela. Abra a conversa. |

## Créditos e limites

| Mensagem | O que fazer |
| --- | --- |
| **Sem créditos** | O saldo acabou. **Adicionar créditos** ou esperar a renovação do mês. |
| **Limite mensal de dados atingido** | O teto de gasto com dados do seu espaço foi alcançado. O limite renova no dia 1º. Peça ao operador para aumentar. |
| **Serviço de busca não configurado** | O servidor ainda não tem o serviço de dados ligado. O operador resolve. |
| **A base da Receita Federal ainda não foi importada** | O servidor ainda não importou os dados desse estado. O operador faz a importação. |

## Computador do bot

| Sintoma | O que fazer |
| --- | --- |
| **O computador está dormindo** | Toque em **Iniciar**. |
| **Os computadores estão desligados neste servidor** | O administrador precisa ligar os computadores. Veja [O computador do bot](/docs/conexoes/computador). |
| **Falha ao inicializar o computador** / **Precisa de recuperação** | Em **Mais ações do computador**, use **Atualizar computador**, **Redefinir** ou **Recuperar**. Cuidado: o trabalho não salvo se perde. |
| **A tela não respondeu** / **O link da tela expirou** | Use **Tentar a tela de novo**. |
| **Tela não conectada** | Recarregue a página e abra o computador de novo. |

## Aplicativos e mensageiros

| Sintoma | O que fazer |
| --- | --- |
| **OAuth expirado** | Toque em **Reconectar OAuth** ou **Reconectar**. |
| **Não está funcionando** em um servidor MCP | Veja **Detalhes do erro**. Confira a URL e o token. |
| **O Telegram não aceitou este token** | Copie de novo o token do @BotFather. |
| WhatsApp com **Pendente** ou desconectado | Leia o QR code outra vez. Use um número separado. |
| **Precisa de atenção** em uma conta remetente | Reconecte a conta. As sequências ficam pausadas até lá. |
| **Importar memória** diz que não encontrou documento | Use **Copiar prompt do Grok Bot**, rode no Grok e cole só o bloco JSON que ele devolver. |
| O painel de um assistente externo mostra erro | Confira a internet e abra o painel de novo. Para tirar o acesso, use **Revogar**. |

## Voz

| Sintoma | O que fazer |
| --- | --- |
| **Falha no microfone** | Libere o microfone nas permissões do navegador ou do sistema. |
| **Este navegador não tem ditado** | Use o Chrome, o app de desktop ou conecte um provedor de voz com transcrição. |
| **Seu provedor de voz está sem crédito** | Recarregue a conta do provedor. |

## Se nada funcionar

1. **Recarregue** a página.
2. **Saia e entre** de novo.
3. Veja se o problema é **só em uma conversa** (tente uma nova) ou **em tudo**.
4. Anote a mensagem exata e o horário, e fale com quem administra o servidor. Em **Detalhes**, o app mostra a causa técnica, útil para o suporte.
