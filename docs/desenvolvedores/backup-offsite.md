# Backup diário para fora do servidor

Um backup que mora no mesmo disco não protege contra a perda da máquina. Esta configuração envia **todo dia**, cifrado, uma cópia do que não se refaz para um bucket S3 (Cloudflare R2, Backblaze B2…).

## O que entra

| Item | Por quê |
| --- | --- |
| Banco do app (só os dados, sem a base da Receita) | Contas, bots, conversas, créditos, usuários. |
| Banco e configuração do Matrix | Registros, tokens e chaves das pontes do WhatsApp e do LinkedIn. |
| O `.env` do servidor | Tem a `ENCRYPTION_KEY`: **sem ela o banco restaurado não abre os segredos cifrados**. |

Fica de fora a base da Receita (`cnpj_*`): é grande e se refaz com o importador.

## Como funciona

- Um timer do systemd roda `infra/compose/backup-offsite.sh` todo dia às **03:30 UTC** (00:30 em Brasília).
- O pacote é cifrado com **age** usando só a **chave pública**, que fica no servidor. A **chave privada** fica com você, no gerenciador de senhas: quem invadir o servidor não consegue abrir os backups antigos.
- O arquivo vai para `daily/althius-AAAAMMDD-HHMMSS.tar.age` no bucket. O script confere o tamanho no destino e apaga o que passou de **15 dias**.

## Instalar

1. No Cloudflare: **R2 Object Storage → Create bucket** (por exemplo `althius-backups`). Depois **Manage R2 API Tokens → Create API token**, com permissão **Object Read & Write** **só nesse bucket**. Anote o *Account ID*, o *Access Key ID* e o *Secret Access Key* (aparece uma vez).
2. Num **terminal seu** (não no chat), rode, trocando o caminho da chave e o IP:

   ```powershell
   ssh -t -i $env:USERPROFILE\.ssh\althius_vps root@IP 'bash /srv/althius/infra/compose/backup-offsite-setup.sh'
   ```

3. O script mostra a **chave privada** do age uma vez: guarde no gerenciador de senhas e digite `SALVEI`. Em seguida pergunta o ID da conta, o bucket e as chaves (a secreta não aparece ao digitar), testa o acesso, agenda o timer e roda o **primeiro backup**.

## Conferir

```bash
systemctl list-timers althius-backup.timer      # próximo horário
journalctl -u althius-backup.service -n 20      # resultado do último
rclone lsl r2:BUCKET/daily | tail -3            # arquivos no bucket
```

Rode também, uma vez por mês, o ensaio de restauração abaixo, porque um backup que nunca foi restaurado não é um backup.

## Restaurar

Numa máquina com Docker, `age` e `rclone`:

```bash
rclone copyto r2:BUCKET/daily/althius-AAAAMMDD-HHMMSS.tar.age backup.tar.age
age -d -i chave-privada.txt backup.tar.age | tar xf -
# saem: app.dump, matrix.sql.gz, matrix-config.tgz e env
```

- **O `.env`**: `env` é o `.env` do servidor. Use a mesma `ENCRYPTION_KEY`.
- **O banco do app**: suba a pilha vazia (as migrações rodam sozinhas), pare a API e o worker, esvazie as tabelas com `infra/compose/truncate-app-tables.sql` e restaure com `pg_restore --data-only --disable-triggers --exit-on-error -1 app.dump`. É o mesmo procedimento de [Migrar para uma VPS nova](./migrar-vps.md), passo 4.
- **O Matrix**: descompacte `matrix-config.tgz` em `/srv/althius-matrix`, suba o banco do Matrix e restaure com `gunzip -c matrix.sql.gz | docker exec -i althius-matrix-postgres-1 psql -U matrix`. As sessões do WhatsApp e do LinkedIn voltam com o banco; se uma não voltar, conecte de novo pelo QR.
- **A base da Receita**: refaça com `cnpj:import`.

## Se a chave privada se perder

Os backups **antigos** deixam de abrir. Rode `backup-offsite-setup.sh` apagando antes `/etc/althius-backup/recipient.txt` para criar uma chave nova, e guarde-a. Por isso a chave privada precisa estar em pelo menos um lugar seguro fora do servidor.
