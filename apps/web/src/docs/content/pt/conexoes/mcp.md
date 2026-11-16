# Servidores MCP

**MCP** é um formato aberto para dar ferramentas novas aos bots. Um **servidor MCP** expõe ações (por exemplo, "consultar o ERP", "abrir um chamado") e o bot passa a usá-las como usa os aplicativos prontos. Use quando o serviço que você precisa não está no catálogo de [Aplicativos](/docs/conexoes/aplicativos).

Abra por **Conectar aplicativos → Gerenciar servidores MCP** (ou **Servidores MCP**).

## Adicionar um servidor

Toque em **Adicionar servidor** e informe:

| Campo | O que colocar |
| --- | --- |
| **Nome do servidor** | Um nome seu. Cada nome só pode ser usado uma vez. |
| **URL do servidor** | O endereço HTTPS do servidor MCP. |
| **Token de acesso** (opcional) | Se o servidor exige. Fica guardado cifrado. |
| **Cabeçalho** (opcional) | Nome e valor de um cabeçalho extra, quando o serviço pede. |

Para servidores que rodam como comando no próprio servidor do Althius (**stdio**), há **Comando**, **Argumentos** e **Variáveis de ambiente**. Esse tipo só aparece quando o administrador liga e é restrito, por segurança.

Toque em **Testar conexão**. O app mostra se o servidor está **Em execução**, quantas **ferramentas** ele oferece e, se falhar, **Detalhes do erro**.

## Servidores que pedem login (OAuth)

Muitos serviços usam login do próprio serviço. Se for o caso, toque em **Conectar OAuth**: uma janela se abre para você autorizar, e o app guarda o acesso (**OAuth conectado**). Quando expira, aparece **OAuth expirado** e **Reconectar OAuth**. Se o serviço exige um app próprio, o app avisa *"Precisa de um ID de cliente OAuth"* e você informa o **ID do cliente** e o **segredo** em **Avançado**.

## Escolher quem pode usar

Em cada servidor, **Agentes** diz quais bots têm acesso. Libere só para quem precisa. Em **Disponível em**, escolha em quais espaços ele vale.

## Editar, desconectar e excluir

- **Editar** muda os dados.
- **Desconectar** tira o OAuth, mantendo o servidor.
- **Excluir** remove o servidor. Se ele estava em mais de um espaço, o app pede confirmação (**Remover de todos os espaços?**).

## Saúde do servidor

Uma linha mostra o estado: **Em execução**, **Não está funcionando**, **Verificando a conexão…**, quando foi **Verificado** e quantas ferramentas ele tem. Se estiver **Não está funcionando**, abra **Detalhes do erro**.

## Cuidados

- Um servidor MCP pode executar ações em nome do bot. **Só conecte servidores em que você confia.**
- As ferramentas de um servidor passam pelas suas [regras de aprovação](/docs/prospeccao/aprovacoes) como qualquer outra.
- Credenciais ficam **cifradas** e não são enviadas ao modelo.
