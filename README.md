# Althius

Althius é um **Revenue OS** para times comerciais B2B: um espaço de trabalho onde bots de IA pesquisam
empresas, encontram quem decide a compra, vigiam sinais de interesse e preparam cadências de contato,
com **aprovação humana** antes de qualquer envio.

Acesso pelo navegador em [app.althius.com.br](https://app.althius.com.br). Os bots também conversam
com você pelo Telegram e pelo WhatsApp.

## Como a Althius funciona

1. **Você conversa com um bot.** Cada pessoa começa com o Orbe, um assistente que lembra das conversas,
   da empresa e do que você já pediu. Dá para criar outros bots, cada um com seu papel, e juntar pessoas
   e bots em um mesmo grupo de conversa. Os bots só entram na conversa do grupo quando alguém os marca com `@`.
2. **O bot monta a sua carteira.** Ele pesquisa empresas que se encaixam no seu perfil de cliente ideal
   (ICP), cadastra as contas e os contatos e completa os dados da empresa, inclusive pela Receita Federal.
   Em **Contas e Contatos** você vê tudo em tabela ou em funil (Kanban), importa e exporta planilhas e abre a
   página de cada conta com o comitê de compra, as interações e o histórico.
3. **Os sinais avisam a hora certa.** Rotinas dos bots vigiam sinais de compra e registram cada um na
   conta. O catálogo de sinais já traz modelos prontos por nicho.
4. **As sequências cuidam do contato.** O bot propõe uma cadência com passos por e-mail, LinkedIn e
   WhatsApp. **Uma pessoa aprova a sequência inteira uma única vez.** Se o contato responde, a sequência
   pausa; se agenda uma reunião, ela termina.
5. **Você decide o que é sensível.** Em **Aprovações**, ações que mexem em dados ou falam com terceiros
   passam por regra: perguntar sempre, deixar um modelo de aprovação decidir (Auto) ou nunca perguntar.
6. **Tudo conecta ao que você já usa.** Cerca de cem aplicativos prontos (CRM, e-mail, agenda, anúncios,
   geração de imagem e vídeo) e servidores MCP. As credenciais ficam cifradas no servidor.

## Recursos

- **Bots persistentes** com conversa, memória, rotinas e histórico próprios
- **Equipe no mesmo espaço:** convites por e-mail, grupos com pessoas e bots, avisos quando alguém marca você
- **Voz e ditado sem chave:** vozes em português e transcrição com pontuação, em um servidor aberto
  (Kokoro e Whisper) que roda ao lado do app; microfone no campo de mensagem
- **Respostas rápidas:** um modelo pequeno responde perguntas curtas; o resto usa o modelo principal do bot
- **Modelos à sua escolha:** conecte o modelo que preferir, sem depender de um único fornecedor
- **Computador do bot:** navegador, terminal e arquivos em um computador isolado por pessoa
- **Créditos e teto de custo** por cliente, com painel do operador
- **Idiomas da interface:** português (Brasil), inglês e mais doze

## Tecnologia

TypeScript, React 19 e Vite, Hono e oRPC, PostgreSQL e Prisma, Better Auth, Graphile Worker, Docker.
O projeto é um monorepo `pnpm`: `apps/` (web, api, worker), `packages/` (domínio, contratos, banco,
adaptadores e interface) e `infra/` (Docker e serviços auxiliares).

## Rodando no seu computador (desenvolvimento)

Você precisa de Node.js 22.22.2 ou mais novo na linha 22, Node.js 24 ou 26+, `pnpm` 9 e Docker.

```bash
git clone https://github.com/Kauedz/althius-app.git
cd althius-app
cp .env.example .env
pnpm install
pnpm dev
```

No `.env`, defina `POSTGRES_PASSWORD` e `POSTGRES_APP_PASSWORD` com valores de `openssl rand -hex 16` e
repita-os em `DATABASE_MIGRATION_URL` e `DATABASE_URL`. Defina também `BETTER_AUTH_SECRET`,
`ENCRYPTION_KEY` e `SCREEN_PROXY_SECRET` com valores longos e independentes. O app conecta ao banco com o
próprio login `althius_app`, sob segurança por linha ([funções do banco](docs/self-host-configuration.md#database-roles)).

O `pnpm dev` usa o Postgres do `DATABASE_URL` quando ele responde; senão, sobe um contêiner local. Ele
aplica as migrações antes de iniciar e mostra o endereço, normalmente `http://127.0.0.1:5173`. Abra, crie
uma conta e conecte um modelo.

## Subindo em um servidor (VPS)

Para produção, use as imagens publicadas, com HTTPS na frente. O guia completo, com a
configuração do Caddy e o endurecimento do servidor, está em
[docs/self-host-production.md](./docs/self-host-production.md), e os computadores dos bots em
[docs/computers-on-vps.md](./docs/computers-on-vps.md).

```bash
mkdir -p althius && cd althius &&
curl -fsSLO https://raw.githubusercontent.com/Kauedz/althius-app/main/infra/compose/install-images.sh &&
bash install-images.sh --prepare-only
# edite o .env (ALTHIUS_HOST=seu.dominio) e rode de novo:
bash install-images.sh
```

Uma VPS pequena (1 processador e 4 GB) aguenta a pilha base, mas sem os computadores dos bots e sem os
servidores opcionais abaixo. Quando o uso crescer, suba para 2 processadores e 8 GB.

### Servidores opcionais

- **Voz e ditado** (`infra/voice`): Kokoro e Whisper em Docker, sem chave. Veja
  [docs/voice-and-calls.md](./docs/voice-and-calls.md).
- **Modelo de decisão aberto** (`infra/decide`): o Laya como modelo de aprovação do modo Auto. Veja
  [docs/self-host-models.md](./docs/self-host-models.md).

## Documentação

- **Para quem usa:** a central de ajuda fica dentro do app, em `/docs` (por exemplo, [app.althius.com.br/docs](https://app.althius.com.br/docs)). O conteúdo está em [`apps/web/src/docs/content`](./apps/web/src/docs/content).
- **Para quem desenvolve:** o [guia do desenvolvedor](./docs/desenvolvedores/README.md) explica a arquitetura, a estrutura do repositório, o ambiente local, o banco, a API, os adaptadores, o worker, o front-end, a segurança, os testes e o deploy.
- [Hospedagem](./docs/self-host.md) e [configuração](./docs/self-host-configuration.md)
- [Contas e login](./docs/self-host-accounts.md) e [segredos](./docs/self-host-secrets.md)
- [Modelos](./docs/self-host-models.md) e [integrações](./docs/self-host-integrations.md)
- [Voz e chamadas](./docs/voice-and-calls.md)
- [Produção](./docs/self-host-production.md), [backup e restauração](./docs/self-host-backups.md) e
  [atualização](./docs/self-host-upgrading.md)
- [Logs e monitoramento](./docs/self-host-observability.md)
- [Visão do produto](./VISION.md)

## Contribuindo

Leia o [CONTRIBUTING.md](./CONTRIBUTING.md) antes de abrir um pull request. Para falhas de segurança,
siga o [SECURITY.md](./SECURITY.md) em vez de abrir uma issue.

```bash
pnpm lint
pnpm check
pnpm test
```
