# Banco de dados

PostgreSQL com **Prisma 7**. O esquema fica em `packages/db/prisma/schema.prisma` (cerca de 140 modelos) e as migrações em `packages/db/prisma/migrations`. O acesso a dados fica em `packages/db/src`, organizado por assunto (contas, sequências, créditos, mensagens, computadores…).

## Funções do banco

O Althius usa dois logins:

| Login | Para quê |
| --- | --- |
| **Dono** (`DATABASE_MIGRATION_URL`) | Aplica as migrações. Cria tabelas, políticas e concessões. |
| **`althius_app`** (`DATABASE_URL`) | Usado pela API e pelo worker em tempo de execução. **Sujeito à segurança por linha.** |

Em produção, **nunca** aponte a API para o login dono. Detalhes em [`self-host-configuration.md`](../self-host-configuration.md#database-roles).

## Segurança por linha (RLS)

O isolamento entre espaços é aplicado **no banco**, e não só no código. Em `packages/db/src/row-security.ts`, toda operação roda em um **contexto**:

- **`tenant`**: limitado a um **espaço** (e, para linhas pertencentes a um usuário, a esse usuário).
- **`system`**: um contorno **explícito e nomeado**, para trabalho que atravessa inquilinos de forma legítima (despacho de jobs, reconciliadores, webhooks antes de resolver o inquilino). Exige uma `reason`.

Sem contexto, as tabelas protegidas **não devolvem linhas e rejeitam escritas**. Portanto:

- Todo código novo que lê ou grava dados de um espaço deve rodar com `runAsTenant`.
- Qualquer `system` precisa de motivo e de revisão: ele é o ponto que pode vazar entre clientes.
- Rotas administrativas **não podem contornar** a RLS para ler conversas, arquivos, memória, contas ou contatos de um espaço.
- Tabelas novas com dados de inquilino precisam de **política de RLS** na própria migração (veja as migrações `row_level_security`).

## Criptografia

- **Segredos** (chaves de API, tokens, senhas de login de site) ficam cifrados com `ENCRYPTION_KEY` (`SECRET_STORE=encrypted`) ou em um cofre externo (Infisical). Nunca vão ao modelo.
- **Conteúdo** de mensagens pode ser cifrado por espaço (`content-encryption.md`). A **chave de criptografia do servidor** é o que abre os dados: **trocá-la com dados existentes os torna ilegíveis**. Faça backup dela separado do banco.
- Em produção, o `.env` só pode ser mexido com cuidado, e a `ENCRYPTION_KEY` deve ser a mesma de qualquer banco que você restaure.

## Migrações

Fluxo normal:

1. Edite `schema.prisma`.
2. Crie a migração e **leia o SQL gerado**.
3. `pnpm db:generate` e `pnpm db:migrate`.
4. Teste com o código **anterior** rodando contra o banco novo.

### A regra da implantação lado a lado

Em produção, a API **antiga** e a **nova** convivem por alguns segundos depois que as migrações são aplicadas. Portanto:

| Mudança | Seguro? | Como |
| --- | --- | --- |
| Adicionar tabela ou coluna | Sim | Coluna nova deve ser opcional ou ter valor padrão. |
| **Apagar** tabela ou coluna | **Só em duas etapas** | Tire do schema e do código e, **no mesmo PR**, adicione uma migração cuja **primeira linha é `-- deferred`**. |
| **Renomear** | Só em etapas | Adicione a coluna nova e preencha; troque o código; apague a antiga com `-- deferred`. |

O comando de migração (`packages/db/src/deferred-migrations.ts`) **segura** uma migração `-- deferred` na primeira execução e a aplica na **seguinte**, quando nada mais em execução lê o que ela apaga. Uma coluna que espera para ser apagada **precisa ser opcional ou ter padrão** enquanto isso. Se precisar, relaxe isso em uma migração comum no mesmo PR.

### Migrações que usam `CONCURRENTLY`

Índices em tabelas grandes são criados com `CREATE INDEX CONCURRENTLY` em **uma migração própria** (sufixo `_idx_concurrent`), sem outras instruções, porque não podem rodar dentro de transação.

## Bases grandes: CNPJ

A base da Receita Federal (`cnpj_*`) é **grande** (dezenas de milhões de linhas e vários índices, cerca de 13 GB no país inteiro). Ela é carregada por `pnpm --filter @althius/api cnpj:import` e atualizada pelo worker. Evite copiá-la em dumps de rotina: exclua `cnpj_*` do dump e importe de novo no destino. Veja [Worker e jobs](./worker-e-jobs.md).

## Backup e restauração

Veja [`self-host-backups.md`](../self-host-backups.md) e os scripts `scripts/backup.sh` e `scripts/restore.sh`. Em produção há também restauração para um ponto no tempo (PITR) em `infra/compose`.

Para copiar **só os dados** de um banco para outro com o mesmo esquema:

1. `pg_dump -Fc --data-only -n public` excluindo `_prisma_migrations` e as tabelas `cnpj_*`.
2. No destino, zere as tabelas do app com `SET session_replication_role = replica` (a tabela de auditoria de cobrança é *append-only* e recusa `TRUNCATE` sem isso).
3. `pg_restore --data-only --disable-triggers --exit-on-error -1`.
4. Use a **mesma `ENCRYPTION_KEY`** do banco de origem.

> **Nunca rode suítes de teste de banco contra o banco do `.env`.** Elas podem reescrever chaves e apagar histórico. Use um banco de teste dedicado.
