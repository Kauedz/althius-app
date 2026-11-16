# Testes e qualidade

## Princípios

- Testes são **determinísticos e offline** por padrão. Nada de rede, relógio real ou aleatoriedade solta.
- Verifique **efeitos observáveis** e **contratos de saída estruturada** com asserções determinísticas.
- **Linguagem natural e afirmações de fato** (por exemplo, "esta resposta está boa?") se julgam com um **LLM** e uma **rubrica explícita e versionada**, calibrada com exemplos revisados. **Não** avalie texto livre com listas de palavras, regex ou comparação exata. Chamadas de julgamento são **opcionais**, neutras quanto ao provedor, têm custo relatado à parte, e um erro do juiz conta como **não qualificado**, nunca como aprovado.
- Teste **o comportamento**, não a implementação.

## O que roda onde

| Camada | Ferramenta | Como |
| --- | --- | --- |
| Unitários | Vitest | `pnpm test` (todos) ou `pnpm exec vitest run --root . <caminho>`. Arquivos `*.test.ts(x)` ao lado do código. |
| Tipos | `tsc` | `pnpm check` (Turbo) ou `pnpm --filter <pacote> check`. |
| Formatação e regras | Biome | `pnpm lint` e `pnpm format`. |
| Banco | Vitest com Postgres | Arquivos `*.postgres.test.ts`, contra um **banco de teste dedicado**. |
| Integração | harness do `testkit` | `pnpm test:integration`. |
| E2E | Playwright (web) e harness | `pnpm test:e2e`. O E2E do **desktop** é executado pelo CI. |
| Verificações com modelos | `testkit` | `pnpm test:pi`, `pnpm test:evals`, `pnpm test:canary`. Usam emuladores determinísticos por padrão. |
| Compose | Scripts de fumaça | `pnpm test:compose-smoke`. |

## Regras práticas

- **Nunca** rode suítes de banco contra o banco do `.env`: elas podem reescrever chaves e apagar histórico.
- Se um arquivo falha ao **carregar** (por exemplo, `EBUSY` em pastas sincronizadas por nuvem), rode de novo antes de investigar: costuma passar sozinho. Rode o app web em blocos, só nas áreas que você tocou.
- Testes de interface mockam o Lingui (`Trans`, `useLingui`).
- **Sites de marketing** (`apps/www`) não têm testes unitários nem E2E: verifique visualmente e com `build`.
- O E2E do **desktop** (`pnpm --filter @althius/desktop test:e2e`) abre janelas reais e **rouba o foco no macOS**. Não rode como verificação de rotina na máquina de um mantenedor.
- **Nunca** acrescente sinalizadores, runners ou serviços falsos específicos de uma funcionalidade às ferramentas de teste ou de captura compartilhadas. Se as fixtures atuais não mostram a tela, diga isso no PR.

## Provedores novos

Todo provedor novo precisa passar pelos **testes de conformidade offline** da interface correspondente em `adapter-kit`, com um servidor falso ou um emulador do `testkit`, e **sem rede**.

## Central de ajuda

`apps/web/src/docs/docs.test.ts` garante que:

- cada página da navegação tem arquivo em português, e não há arquivo sem página;
- só se traduz o que existe;
- cada página tem introdução e ao menos uma seção;
- **todo link** entre páginas aponta para uma página, e um âncora, que existem;
- a busca acha sem acento e respeita o ranking.

Rode com `pnpm exec vitest run --root . apps/web/src/docs`.

## Antes de abrir um PR

1. `pnpm lint` e `pnpm check` limpos nas áreas tocadas.
2. Os testes das áreas tocadas verdes.
3. Catálogos de tradução atualizados (14 idiomas), se houve texto novo.
4. Mudanças de interface: veja a tela e anexe a captura do E2E.
5. Descrição no formato do projeto: **What**, **Why**, **Changes**, **Risk** (só se houver) e **Tested**.
