# Guia do desenvolvedor

Esta pasta explica **como o Althius é feito** para quem vai manter, estender ou operar o código. Quem **usa** o app encontra o guia dele na central de ajuda, dentro do próprio produto (`/docs`), e o código dessa central está descrito em [Central de ajuda](./central-de-ajuda.md).

Leia na ordem se for a primeira vez:

| # | Documento | Para quê |
| --- | --- | --- |
| 1 | [Arquitetura](./arquitetura.md) | Os blocos do sistema e o caminho de uma mensagem até a resposta do bot. |
| 2 | [Estrutura do repositório](./repositorio.md) | Cada app e cada pacote, e o que pode depender de quê. |
| 3 | [Ambiente local](./ambiente-local.md) | Rodar, testar e fazer migrações no seu computador. |
| 4 | [Banco de dados](./banco-de-dados.md) | Prisma, segurança por linha, migrações e a regra do `-- deferred`. |
| 5 | [API](./api.md) | Hono, oRPC, rotas, autenticação e erros. |
| 6 | [Adaptadores e provedores](./adaptadores.md) | Interfaces neutras de fornecedor e como acrescentar um provedor. |
| 7 | [Worker e jobs](./worker-e-jobs.md) | Rotinas, sequências, importação da Receita e filas no Postgres. |
| 8 | [Front-end](./frontend.md) | O app web (também usado no desktop), i18n, tokens e telas. |
| 9 | [Domínio da prospecção](./dominio-prospeccao.md) | Contas, contatos, sinais, sequências, aprovações e créditos. |
| 10 | [Segurança](./seguranca.md) | Autenticação, segredos, computadores, aprovações e o que nunca fazer. |
| 11 | [Testes e qualidade](./testes.md) | O que roda onde, e as regras para testes determinísticos. |
| 12 | [Deploy](./deploy.md) | Imagem, Compose, VPS e o script de atualização. |
| 13 | [Central de ajuda](./central-de-ajuda.md) | Como o portal de documentação do usuário funciona e como escrever páginas. |
| 14 | [Migrar para uma VPS nova](./migrar-vps.md) | Roteiro para levar tudo (app, dados, voz, Matrix, computadores) para outro servidor. |
| 15 | [Backup para fora do servidor](./backup-offsite.md) | Backup diário cifrado para um bucket S3 e como restaurar. |

## Documentos que já existem

A pasta [`docs/`](../) tem guias mais detalhados, em inglês, que este guia referencia em vez de repetir:

- Hospedagem: [`self-host.md`](../self-host.md), [`self-host-production.md`](../self-host-production.md), [`self-host-configuration.md`](../self-host-configuration.md), [`self-host-backups.md`](../self-host-backups.md), [`self-host-upgrading.md`](../self-host-upgrading.md).
- Execução de bots: [`run-execution.md`](../run-execution.md), [`computer-runtime.md`](../computer-runtime.md), [`computers-on-vps.md`](../computers-on-vps.md), [`self-host-sandbox-providers.md`](../self-host-sandbox-providers.md).
- Modelos e voz: [`models.md`](../models.md), [`self-host-models.md`](../self-host-models.md), [`voice-and-calls.md`](../voice-and-calls.md).
- Produto: [`bots-and-chats.md`](../bots-and-chats.md), [`approvals.md`](../approvals.md), [`memory.md`](../memory.md), [`routines.md`](../routines.md), [`integrations.md`](../integrations.md).

## Regras do projeto

As regras que valem para todo mundo estão em [`AGENTS.md`](../../AGENTS.md) e em [`CONTRIBUTING.md`](../../CONTRIBUTING.md). As mais importantes:

- O repositório é **público em princípio**: nunca coloque segredos, `.env`, endereços privados ou dados reais em arquivos versionados.
- Nenhum fornecedor externo é obrigatório. Fornecedores ficam atrás de **interfaces neutras** e só aparecem em **adaptadores**.
- Interface mínima: cada palavra visível é interface. Pergunte primeiro o que dá para remover.
- Testes são **determinísticos e offline** por padrão.
