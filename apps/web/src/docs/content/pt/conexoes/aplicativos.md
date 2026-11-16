# Aplicativos

Os bots ficam muito mais úteis quando falam com as ferramentas que você já usa: CRM, e-mail, agenda, planilhas, anúncios, geração de imagem e vídeo. O Althius oferece **cerca de cem aplicativos prontos** para conectar, e você pode adicionar outros.

Abra pelo menu da conta, em **Conectar aplicativos**.

## Conectar um aplicativo

1. Procure em **Pesquisar apps**, ou navegue pelas categorias: **Recomendados**, **Vendas e CRM**, **Comunicação**, **Marketing**, **Produtividade**, **Dados**, **Finanças**, **Design**, **Desenvolvedor**, **Recrutamento e RH** e **Segurança e operações**.
2. Abra o aplicativo e toque em **Conectar**.
3. Conforme o app, você vai:
   - **Entrar** na conta dele, em uma janela segura (a maioria usa isso);
   - ou colar uma **Credencial** (uma chave de API ou um token).
4. Escolha **em quais espaços** ele fica disponível: **Todos os espaços** ou só alguns.

Depois de conectado, o aplicativo aparece como **Conectado**, com quantas **ferramentas** ele oferece aos bots.

> **Suas credenciais ficam protegidas.** Elas são **cifradas** no servidor e **nunca são enviadas ao modelo de IA**. O bot usa a conexão, mas não enxerga a senha nem a chave.

## Usar com os bots

- **Peça pela conversa:** *"Envie esta conta para o HubSpot"*, *"Veja minha agenda de amanhã"*, *"Busque os e-mails do cliente Y."*
- **Escolha qual conta usar** quando há mais de uma: marque o aplicativo com `@` no campo de mensagem.
- **Neste bot:** em cada aplicativo, **Usar neste bot** liga ou desliga o acesso por bot, para um bot ter só o que precisa.
- Quando um bot precisa de um app que ainda não está conectado, ele mostra um **cartão para conectar**, sem você ter que procurar.

## Mais de uma conta do mesmo aplicativo

Use **Adicionar outro** e dê um **Rótulo da conta** (por exemplo, *"Comercial"* e *"Financeiro"*). Os bots passam a poder escolher.

## Adicionar um aplicativo que não está na lista

Em **Adicionar personalizado**, informe o nome e o endereço do serviço e escolha a autenticação: **Sem autenticação**, **Token portador** ou **Cabeçalho da chave API**. O Althius **Verifica e adiciona** o serviço. Para ferramentas mais avançadas, use [Servidores MCP](/docs/conexoes/mcp).

## Remover

**Desinstalar** (ou **Remover**) tira o aplicativo. Se ele estava em vários espaços, o app avisa **Remover de todos os espaços?** antes de apagar.

## CRMs

Para enviar contas e contatos ao seu CRM, conecte **HubSpot**, **Pipedrive** ou **Salesforce** aqui. Depois use **Enviar ao CRM** na conta, ou peça ao bot. Veja [Contas remetentes e CRM](/docs/conexoes/remetentes).

## Geração de imagem e vídeo

Aplicativos como o **Higgsfield** conectam com a chave de API da sua conta e deixam o bot criar imagens e vídeos. O custo é cobrado pelo serviço, da conta de quem conectou.

## Quando não aparece nada

Se a tela mostra *"Nenhum catálogo de aplicativos gerenciados está configurado nesta implantação"*, o seu servidor ainda não tem o catálogo ligado. Quem administra o servidor liga isso nas configurações. Os servidores MCP continuam disponíveis.
