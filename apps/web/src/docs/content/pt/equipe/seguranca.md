# Segurança da conta

Aqui estão as proteções da sua conta e as ferramentas para cuidar dos seus dados. Tudo fica em **Configurações → Geral** (seção **Segurança**) e em **Cofre**.

## Senha

- **Alterar senha:** informe a **senha atual**, a **nova senha** e confirme. A senha atualizada vale na hora.
- **Definir senha:** se você entra por código ou por SSO e nunca criou uma senha, o app envia um e-mail (**Confira seu e-mail**) com o link para definir.
- **Esqueceu a senha?** Na tela de entrada, use o link de redefinição enviado ao seu e-mail.

Use uma senha longa e única. O servidor pode recusar senhas conhecidas por vazamentos.

## Chave de acesso (passkey)

A **chave de acesso** troca a senha pela biometria do aparelho (digital, rosto ou PIN) e é a forma mais segura de entrar.

- **Adicionar chave de acesso:** o app guia você e o aparelho pede a confirmação.
- **Renomear** e **Excluir**: dê um nome reconhecível a cada uma (por exemplo, *"Celular"*).
- Na entrada, use **Entrar com chave de acesso**.

O app também oferece *"Adicionar uma chave de acesso para entrar mais rápido?"* depois de um login. Você pode **Dispensar**.

## Confirmar que é você

Ações sensíveis, como excluir a conta, exigem **Confirme que é você**: use a senha ou receba um **código por e-mail**.

## SSO

Se a sua empresa usa login único, a opção **Continuar com…** aparece na entrada, e dá para **Vincular SSO** a uma conta que já existe. Para vincular, entre antes na conta e tente de novo.

## Sites confiáveis

Quando um bot ou uma mensagem traz um link externo, o app pergunta **Abrir link externo?**. Marque **Sempre abrir {site}** para confiar naquele site. Em **Sites confiáveis** você vê e **remove** os que liberou.

Imagens da web só carregam sozinhas se você ligar **Carregar imagens da web automaticamente** em Geral. Desligado, é mais privado.

## Cofre da conta: senhas e chaves

Os bots às vezes precisam de uma senha ou de uma chave de API (para entrar em um site, por exemplo). Guarde em **Configurações → Cofre**, e não no chat.

- **Adicionar credencial:** escolha o tipo e preencha.

| Tipo | Para quê |
| --- | --- |
| **Login de site** | Usuário e senha de um site. |
| **Token de acesso** | Uma chave ou token. |
| **Autenticação básica** | Usuário e senha em chamadas de API. |
| **Cabeçalho personalizado** | Um cabeçalho específico. |

- **Variável de comando:** o nome pelo qual os comandos do bot acessam o valor (letras minúsculas, números e `_`).
- Os valores ficam **cifrados**. Dá para **Mostrar**, **Copiar** e **Substituir valor**, mas os bots **nunca veem a senha**, só usam a credencial.
- **Remover** impede os bots de usarem a credencial.
- As credenciais são **suas**: outros membros não as veem. Um espaço pode ter um cofre próprio.

Quando o bot pede uma senha na conversa, o campo é **protegido** e o valor vai direto para o cofre. Veja [O computador do bot](/docs/conexoes/computador).

## Seus dados

Em **Geral → Dados da conta**:

- **Exportar dados:** baixa uma cópia das suas conversas, bots e arquivos.
- **Importar dados:** restaura uma exportação anterior.
- **Importar um agente:** traz um agente do OpenClaw ou do Hermes. Veja [Bots e conversas](/docs/conversar/bots).

## Excluir a conta

**Excluir conta** apaga **para sempre** a conta e os seus dados. O app envia um **código de exclusão** por e-mail e pede para você confirmar. Não dá para desfazer. Exporte antes se quiser guardar uma cópia.

## Boas práticas

- Ative uma **chave de acesso**.
- Nunca cole senhas ou chaves no chat: use o **Cofre**.
- Revise de vez em quando os **membros** do espaço e os **assistentes externos** conectados.
- Se perder um aparelho, **exclua a chave de acesso dele** e troque a senha.
