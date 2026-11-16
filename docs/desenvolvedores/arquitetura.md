# Arquitetura

O Althius é **um produto em várias superfícies**: web, desktop (Electron, que hospeda a interface web) e mobile (Expo). A lógica, os contratos e a interface reutilizável ficam em **pacotes** compartilhados. O que é genuinamente nativo (navegação, armazenamento, permissões) fica em cada app.

## Os blocos

```mermaid
flowchart LR
  subgraph Clientes
    Web[Web / Electron<br/>apps/web]
    Mobile[Mobile Expo<br/>apps/mobile]
    Msg[Mensageiros<br/>Telegram, WhatsApp, Slack]
    Ext[Assistentes externos<br/>MCP somente leitura]
  end
  API[API<br/>apps/api<br/>Hono + oRPC]
  Worker[Worker<br/>apps/worker<br/>Graphile Worker]
  DB[(PostgreSQL<br/>Prisma + RLS)]
  Prov[Provedores<br/>modelos, computadores,<br/>voz, e-mail, dados]
  Web --> API
  Mobile --> API
  Msg --> API
  Ext --> API
  API --> DB
  Worker --> DB
  API --> Prov
  Worker --> Prov
```

- **API** (`apps/api`): recebe as chamadas dos clientes, autentica, valida, orquestra e responde. É também onde os webhooks entram (mensageiros, cobrança, Unipile, Matrix).
- **Worker** (`apps/worker`): executa o que não deve esperar uma requisição: rotinas agendadas, envio de sequências, atualização da base da Receita, reconciliação com CRM e recuperação de execuções.
- **PostgreSQL**: a **única** fonte de verdade. Filas, leases e coordenação entre processos usam o próprio Postgres.
- **Provedores**: modelos de IA, computadores dos bots, voz, e-mail, enriquecimento e memória. Todos atrás de interfaces neutras (veja [Adaptadores](./adaptadores.md)).

## Princípios de projeto

1. **O front-end expressa intenção e mostra estado.** Quem orquestra, autoriza, valida, tenta de novo, recupera e traduz provedores é o **backend**.
2. **Compartilhe o que é compartilhável.** Comportamento, contratos, regras de API e interface reutilizável vão para pacotes. Só o genuinamente nativo fica específico de plataforma.
3. **Muitos usuários, várias instâncias.** O trabalho que espera a rede começa assim que chega: nada de contador global de vagas, loop de fila única ou salto de fila no caminho quente. Limite só o recurso específico que precisa (um bot, um computador, o limite de um provedor) e coordene entre processos por **claims e leases no Postgres**.
4. **Fornecedor é opcional.** Pacotes que a maioria não usa carregam por `import()` dinâmico só quando configurados.
5. **Segurança primeiro** em autenticação, segredos, fronteiras de sandbox, comandos no host e integrações.

## O caminho de uma mensagem

1. O cliente chama a API (oRPC) para enviar a mensagem em uma conversa.
2. A API grava a mensagem e cria uma **execução** (`run`) para o bot, aplicando as regras de aprovação e o escopo do espaço.
3. O **executor** (`packages/adapters/src/executor.ts`) escolhe o modelo da execução (principal, ou o de respostas rápidas para mensagens curtas e leves), monta o contexto (instruções, memória, cofre, histórico) e roda o agente (runtime **Pi**).
4. O agente chama **ferramentas** (contas, contatos, sinais, sequências, navegador, terminal, conectores). Ações sensíveis passam pelo mecanismo de **aprovação**; se for preciso, a execução fica esperando o usuário.
5. Eventos (`events`) são gravados e transmitidos ao cliente, que renderiza a resposta aos poucos.
6. Gastos (IA e créditos de dados) são registrados em tabelas próprias, com reserva antes e estorno do que não foi usado.

Os detalhes de execução, retomada e cancelamento estão em [`docs/run-execution.md`](../run-execution.md).

## Superfícies do cliente

| Superfície | Pasta | Observação |
| --- | --- | --- |
| Web | `apps/web` | React 19 + Vite. A mesma interface roda dentro do Electron. |
| Desktop | `apps/desktop` | Electron: janela, atualização, ponte nativa para o computador local. |
| Mobile | `apps/mobile` | Expo Router, controles nativos do iOS e do Android. Pode divergir da web quando o padrão nativo é melhor. |
| Site | `apps/www` | Site de marketing em Astro. Não tem testes, só verificação visual e build. |

## Fluxos que atravessam tudo

- **Autenticação**: Better Auth, sessões por cookie, passkeys, código por e-mail, SSO opcional. Veja [Segurança](./seguranca.md).
- **Multi-inquilino**: cada **espaço** é um limite de isolamento aplicado no banco por segurança por linha. Veja [Banco de dados](./banco-de-dados.md).
- **Créditos e custos**: dois medidores (uso de IA e créditos da plataforma) em contas e lotes próprios. Veja [Domínio da prospecção](./dominio-prospeccao.md).
- **Mensageria**: WhatsApp pela ponte `mautrix` (Matrix), Telegram, Slack e Unipile para envio das sequências. Os eventos entram pela API e viram mensagens do bot.
