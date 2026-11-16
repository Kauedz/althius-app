# Segurança

Tratamos como **sensíveis**: autenticação, manuseio de segredos, fronteiras de sandbox, comandos no host e integrações. Para relatar uma falha, siga o [`SECURITY.md`](../../SECURITY.md) em vez de abrir uma issue pública.

## Regras de ouro

1. **O repositório é tratado como público.** Nada de segredos, `.env`, endereços privados, dados pessoais ou de clientes em arquivos versionados, mensagens de commit, PRs ou issues. Use valores fictícios. Revise `git status` e o diff **staged** antes de commitar, e nunca force a inclusão de arquivos ignorados.
2. **Se dados privados aparecerem**, pare e avise o mantenedor.
3. **Descreva resultados de teste em palavras**, sem colar saída de ferramenta. Nada que identifique pessoa, máquina ou conta (caminhos locais, usuários, hosts, e-mails, IDs de conta).
4. **Nunca** coloque métricas de negócio (análises, tráfego, conversão, receita) em commits, PRs ou issues.

## Autenticação

- **Better Auth** (`packages/auth`): e-mail e senha, código por e-mail, **passkeys**, SSO opcional e redefinição de senha.
- Operador = e-mail em `ALTHIUS_ADMIN_EMAILS` **e** e-mail verificado. Rotas administrativas passam por `requireAdminAccess` (403 "Admins only").
- Cadastro restrito por `SIGNUPS_ENABLED`, `SIGNUP_ALLOWLIST` (e-mails ou `@domínios`) e, opcionalmente, `SIGNUP_APPROVED_ONLY`.
- Ações sensíveis (excluir conta, trocar credenciais) pedem **confirmar a identidade** (`identity-confirmation.ts`).
- Há limite de taxa nas rotas de autenticação (`RateLimit`).

## Isolamento entre clientes

- **Segurança por linha** no PostgreSQL, por espaço. Sem contexto, nada é lido nem gravado. O contexto `system` é um contorno explícito e deve ter motivo. Veja [Banco de dados](./banco-de-dados.md).
- O app usa o login `althius_app`, **nunca** o dono do banco.
- Nenhuma rota de administração pode ler conversas, arquivos, memória, contas ou contatos de um espaço.

## Segredos

- Guardados **cifrados** (`ENCRYPTION_KEY`) ou em um cofre externo; **nunca** enviados ao modelo, nunca registrados em logs.
- A chave de criptografia deve ter backup **separado** do banco. Sem ela, os dados cifrados são perdidos.
- Em ambientes novos, **gere** os segredos no servidor (`openssl rand -hex 32`) e **não** os imprima em terminais compartilhados.
- Chaves de provedores configuradas pelo usuário ficam no **cofre da conta**, e não em variáveis de ambiente.
- O app nunca pede a um bot que **imprima** um segredo: credenciais entram por **campo protegido** direto no cofre.

## Computadores dos bots (sandbox)

- Cada pessoa tem o **seu** computador, isolado, com todas as capacidades Linux removidas e `no-new-privileges`, em rede própria.
- O **supervisor** que cria os contêineres **não** é publicado em nenhuma porta do host.
- A **saída de rede** dos computadores é restrita por regras (`restrict-computer-egress.sh`), e a lista de destinos é revisável.
- `SANDBOX_PROVIDER=desktop` roda comandos no próprio host e **só é aceito em desenvolvimento**.
- Há limites de memória, CPU e processos por computador, e tetos por pessoa e por espaço.

## Aprovações

Ações que falam com terceiros ou mexem em dados passam por **aprovação** ou por uma regra explícita. Mensagens que o bot escreve por conta própria **esperam o sim humano**. O modo **Auto** só decide quando o modelo de decisão tem confiança acima do mínimo; abaixo disso, pergunta à pessoa.

## Integrações

- Credenciais de OAuth e chaves ficam cifradas. Webhooks validam **assinatura** (HMAC) antes de qualquer efeito.
- Servidores MCP só entram por **URL HTTPS** ou, no caso de comando local (`stdio`), por **lista de comandos permitidos** habilitada pelo operador.
- Links externos exigem **confirmação** (com opção de confiar em um site).
- A leitura por **assistentes externos** é **somente leitura**.

## Host e rede

O script de endurecimento do host (`infra/compose/harden-host.sh`) **muda o SSH** (login de root, usuários permitidos, senhas). **Não o rode às cegas**: ele pode trancar você para fora. Aplique as proteções uma a uma e **teste a entrada em uma segunda sessão** antes de fechar a primeira. Mínimo recomendado: login só por chave, firewall com 22, 80 e 443, limite de tentativas, atualizações automáticas de segurança e `fail2ban`.

## Checklist de revisão

- [ ] A mudança respeita a RLS? Algum `system` novo tem motivo?
- [ ] Algum segredo pode chegar a log, erro, URL, modelo ou cliente?
- [ ] Toda entrada é validada por um contrato?
- [ ] Algo novo fala com terceiros sem aprovação?
- [ ] Uma dependência nova é de marca estabelecida e vem por `import()` dinâmico se for opcional?
- [ ] Nada de dados pessoais ou de clientes no diff?
