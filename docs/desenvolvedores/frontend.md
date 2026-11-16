# Front-end

O app web (`apps/web`) é **React 19 + Vite**, com **React Router** e **Lingui**. O Electron o hospeda, então web e desktop compartilham a mesma interface. O mobile (`apps/mobile`) é nativo-primeiro e compartilha contratos e regras, não telas.

## Estrutura de `apps/web/src`

| Pasta | Conteúdo |
| --- | --- |
| `pages/` | Telas e painéis (conversas, contas, sequências, sinais, aprovações, configurações, administração). |
| `pages/shell/` | O "casco" do app: barra lateral, campo de mensagem, painel do bot, computador, menu de comandos. |
| `components/` | Componentes reutilizáveis de produto. `components/ai/` tem os momentos de IA (carregando, brilho, sucesso). |
| `docs/` | A **central de ajuda**. Veja [Central de ajuda](./central-de-ajuda.md). |
| `lib/` | Lógica de cliente: `rpc`, sessão, idioma, ditado, preferências, atalhos. |
| `locales/` | Catálogos Lingui, um por idioma. |
| `styles.css` | Estilos globais e animações próprias do app. |

## Rotas

Estão em `src/App.tsx`:

- Públicas: `/` (boas-vindas), `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, `/docs/*`.
- Autenticadas: `/app` e subrotas (`/app/g/:groupId`, `/app/:botId`, `/app/contas`, `/app/sequencias`, `/app/sinais`, `/app/aprovacoes`, `/app/artifacts`, `/app/board`), `/onboarding`, `/invite/:id`, `/integrations/setup`.
- Administrativas: `/admin/intelligence`, `/admin/plugins`.

Os módulos fixos da barra lateral (Contas, Sequências, Sinais, Aprovações) são declarados em `src/lib/shell-modules.ts`.

## Sistema de design

- **Cores** só por **tokens semânticos** de `@althius/ui-tokens` (`background`, `card`, `muted`, `border`, `primary`, `destructive`, `success`, `warning`…), com **uma fonte TypeScript** que gera o `tokens.css`. **Nunca** coloque um hex de produto nem `[var(--…)]` como valor arbitrário.
- O app é **monocromático**: `primary` é a tinta. Só os **bots** carregam cor de identidade.
- **Componentes**: shadcn/ui sobre Base UI, vendorizados em `packages/ui-web` com `pnpm exec shadcn add`, **só do registro oficial** (registros de terceiros são risco de cadeia de suprimentos). Reaproveite antes de escrever interface à mão.
- **Textos**: cada palavra visível é interface. Comece perguntando o que dá para **remover**, e prefira divulgação progressiva a explicações permanentes. Se um PR acrescenta texto visível, a descrição deve **citar o texto**, dizer por que é necessário e por que removê-lo ou mostrá-lo só quando relevante não funcionaria.
- **Acessibilidade**: dê nomes curtos e acessíveis aos controles (rótulos de ícones, `aria-label`).

## Internacionalização

- Todo texto visível usa `Trans`/`useLingui` do Lingui.
- Depois de mexer: `pnpm --filter @althius/web intl:extract`, preencha o `pt-BR` e **versione os 14 catálogos**.
- O idioma ativo vem de `lib/i18n`. A central de ajuda escolhe o guia por idioma (`pt` para qualquer português, `en` para o resto, com *fallback* para português quando falta tradução).
- Mensagens longas de ajuda **não** vão pelo Lingui: ficam em arquivos Markdown.

## Dados e estado

- Chamadas ao servidor pelo **cliente oRPC** (`lib/rpc`), com tipos vindos de `@althius/contracts`.
- O cache e a revalidação ficam em `lib/query` (por usuário).
- A sessão vem do Better Auth (`lib/auth`), com tratamento para o servidor inalcançável (o app espera e tenta de novo, em vez de mandar o usuário ao login).
- Preferências por aparelho (Enter envia, densidade da barra, aparência) ficam no `localStorage`, sempre dentro de `try/catch`.

## Página de boas-vindas

`pages/Welcome.tsx`: logo, frase, **Cadastre-se** e **Entrar**, os bots decorativos (corpos celestes de `@althius/ui-web`) e o link para a ajuda. Os botões usam `buttonVariants` do sistema, sem tamanhos próprios. A animação dos bots (`welcome-float`) só roda quando o usuário não pede movimento reduzido.

## Testes

- Unitários com **Vitest** e **jsdom**, ao lado do arquivo (`*.test.tsx`).
- Os testes de interface mockam o `Trans` e o `useLingui`.
- **Páginas de marketing** (`apps/www`) **não têm testes**: verifique visualmente e com `build`.
- O E2E do desktop (Playwright) **abre janelas reais do Electron e rouba o foco no macOS**. Não rode como rotina na máquina de um mantenedor: deixe para o CI.

## Verificando uma mudança de tela

1. Rode `pnpm dev` e abra a tela.
2. Veja **claro e escuro** e uma **largura de celular** (375 px).
3. Percorra o fluxo com teclado.
4. Em mudanças de interface, anexe ao PR a captura de tela do E2E do CI (ou explique por que não há, no caso de telas nativas).
