# Migrar para uma VPS nova

Roteiro para levar a Althius de um servidor para outro (por exemplo, da Hostinger para a Contabo), com tudo ligado: app, voz e ligações, modelo de decisão (Laya), computadores dos bots, WhatsApp e LinkedIn (Matrix) e a base da Receita. A VPS antiga **continua no ar** até a nova passar na conferência final.

> Nunca cole segredos no chat nem em arquivos versionados. Os segredos novos são **gerados no próprio servidor**, e os que precisam ser iguais aos antigos (a `ENCRYPTION_KEY`) **viajam de servidor para servidor**, pela sua máquina como ponte, sem aparecer na tela.

## 0. O que você precisa

- A VPS nova: Ubuntu 24.04, com a **chave pública SSH** do `scripts/deploy-vps.sh` cadastrada no painel do provedor.
- O endereço IP da nova (`NOVO`) e o da antiga (`ANTIGO`).
- O domínio (por exemplo `app.exemplo.com`) e acesso ao painel de DNS.
- Tamanho mínimo para tudo ligado: **16 GB** de memória. Com 24 GB sobra folga para computadores dos bots.

## 1. Preparar o servidor

```bash
scp scripts/provision-vps.sh root@NOVO:/root/
ssh root@NOVO 'bash /root/provision-vps.sh'
```

Instala Docker e Node 22, liga o firewall (22 com limite, 80 e 443), `fail2ban`, atualizações automáticas, 4 GB de memória de troca e um SSH mais restrito. Em **outra janela**, confirme que entra por chave, e só então:

```bash
ssh root@NOVO 'bash /root/provision-vps.sh --lock-ssh'
```

## 2. O `.env` do servidor novo

Copie o `.env` do antigo para o novo **sem passar pela tela**:

```bash
ssh root@ANTIGO 'cat /srv/althius/.env' | ssh root@NOVO 'umask 077; cat > /srv/althius/.env'
```

Depois ajuste no novo (`ssh root@NOVO` e edite `/srv/althius/.env`), mantendo a `ENCRYPTION_KEY` **igual**:

```env
# Computadores dos bots neste servidor (docs/computers-on-vps.md)
SANDBOX_PROVIDER=docker
SANDBOX_SUPERVISOR_TOKEN=<openssl rand -hex 32, gerado no servidor>

# Voz completa: fala e ditado (docs/voice-and-calls.md)
VOICE_SERVER_URL=http://voice:8890
VOICE_WHISPER_SIZE=small
VOICE_PRELOAD=1
VOICE_MAX_PARALLEL=2

# Modelo de decisão aberto (docs/self-host-models.md)
ALTHIUS_AUTO_REVIEW_PROVIDER=laya
ALTHIUS_LAYA_URL=http://decide:8000/v1/systemone

# Sem esta linha a API recusa falar com os serviços internos "voice" e "decide":
# o ditado dá "fetch failed" e as respostas não são faladas
ALTHIUS_OPENAI_COMPAT_PRIVATE_HOSTS=voice,decide

# Tempo parado até o computador de um bot dormir (30 minutos)
SANDBOX_IDLE_MS=1800000
```

Quais arquivos do Compose entram vem destas linhas (`infra/compose/compose-files.sh`). Se o domínio é o mesmo, `ALTHIUS_HOST` e as URLs ficam como estão.

## 3. Subir o app

Sem depender do Docker do seu computador, construindo a imagem no servidor:

```bash
scripts/deploy-vps.sh --build-on-server root@NOVO
```

A primeira vez baixa as imagens base e constrói o app (alguns minutos). Confira com `docker ps` que `postgres`, `api`, `worker`, `web`, `caddy`, `voice`, `decide` e o supervisor estão saudáveis.

## 4. Copiar os dados

O banco novo nasce vazio, com as migrações aplicadas. Pare a escrita no antigo (avise as pessoas) e copie **só os dados** (a base da Receita é refeita no passo 5):

```bash
# no ANTIGO: gera o arquivo, sem as tabelas da Receita nem as de controle de migração
ssh root@ANTIGO 'cd /srv/althius && docker compose --env-file .env -f infra/compose/docker-compose.prod.yml exec -T postgres \
  sh -c "pg_dump -U \$POSTGRES_USER -d \${POSTGRES_DB:-althius} -Fc -a -n public \
         -T _prisma_migrations -T _deferred_migrations -T \"cnpj_*\"" > /tmp/dados.dump'
scp root@ANTIGO:/tmp/dados.dump root@NOVO:/srv/althius/dados.dump
```

No NOVO, pare a API e o worker, esvazie as tabelas do app (`infra/compose/truncate-app-tables.sql`) e restaure:

```bash
ssh root@NOVO
cd /srv/althius
C="docker compose --env-file .env -f infra/compose/docker-compose.prod.yml"
$C stop api worker
$C exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "${POSTGRES_DB:-althius}" -v ON_ERROR_STOP=1' < infra/compose/truncate-app-tables.sql
$C exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "${POSTGRES_DB:-althius}" --data-only --disable-triggers --exit-on-error -1' < dados.dump
files=$(bash infra/compose/compose-files.sh .env)
docker compose --env-file .env $files up -d --wait --pull never
rm dados.dump
```

Faça antes um **backup do banco novo** (`pg_dump -Fc`) caso algo dê errado. Confira depois o número de usuários, bots e mensagens nos dois servidores.

> **Backup antes de tudo.** Tire um snapshot da VPS nova no painel do provedor antes de restaurar.

## 5. A base da Receita

Refaça a importação no servidor novo (é mais rápida com mais processadores):

```bash
ssh root@NOVO 'cd /srv/althius && docker compose --env-file .env -f infra/compose/docker-compose.prod.yml \
  run -d --no-deps --name althius-cnpj-import api node --enable-source-maps dist/cli/import-cnpj-base.js'
```

Acompanhe com `docker logs -f althius-cnpj-import`. A busca por atividade só funciona quando termina. Se cair, retome com `--start-at Estabelecimentos<N>.zip`.

## 6. Computadores dos bots

Siga [`computers-on-vps.md`](../computers-on-vps.md): a imagem do computador e o supervisor entram com `SANDBOX_PROVIDER=docker`, e a **saída de rede restrita** é instalada com `infra/compose/restrict-computer-egress.sh`. Teste abrindo um bot e pedindo para abrir um site.

## 7. WhatsApp e LinkedIn (Matrix)

```bash
ssh root@NOVO 'cd /srv/althius && ALTHIUS_MATRIX_MODE=server node infra/matrix/setup.mjs'
ssh root@NOVO 'cd /srv/althius && docker compose --env-file .env -f infra/compose/docker-compose.prod.yml up -d --no-deps api worker'
```

O instalador cria os segredos, constrói as pontes do código (precisa de memória: use o servidor grande), gera as configurações, grava as variáveis `MATRIX_*` no `.env` e sobe Synapse, banco e pontes na rede da produção. As conexões **não viajam**: cada pessoa conecta de novo, lendo o QR do WhatsApp e entrando no LinkedIn, em **Sequências → Contas remetentes**.

## 8. Trocar o domínio

1. Antes, teste o servidor novo sem mexer no DNS: `curl --resolve app.exemplo.com:443:NOVO https://app.exemplo.com/health`.
2. No painel do DNS, aponte o registro **A** do domínio para `NOVO`. O Caddy obtém o certificado sozinho.
3. Se o seu provedor deu IPv6, aponte o registro **AAAA** também (ou não use IPv6).

## 9. Conferência final

- [ ] O site abre com HTTPS e o login funciona com a senha antiga.
- [ ] Contagem de usuários, bots, contas e mensagens igual à do servidor antigo.
- [ ] Um bot responde e o **ditado** transcreve; **Ligar** conversa por voz.
- [ ] O modo **Auto** das aprovações decide (Laya).
- [ ] O computador de um bot abre um site; **Assumir o controle** mostra a tela.
- [ ] WhatsApp e LinkedIn conectam por QR e mandam uma mensagem de teste.
- [ ] A busca na Descoberta devolve empresas (depois da importação).
- [ ] E-mail de convite sai (Resend) e o Telegram responde (**só um** servidor ligado, senão o bot dá conflito).
- [ ] Backup diário do banco para fora do servidor está rodando (veja [Deploy](./deploy.md)).

## 10. Desligar o antigo

Só depois de alguns dias sem problemas: pare a pilha antiga (`docker compose down`, **sem** `-v`), guarde um último backup e cancele a VPS no painel. Não deixe os dois servidores ligados com os mesmos dados: rotinas e sequências enviariam mensagens duplicadas, e o bot do Telegram entra em conflito.
