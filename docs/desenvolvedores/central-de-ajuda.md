# Central de ajuda

A **central de ajuda** é o guia de uso do Althius, **dentro do próprio app**, em `/docs`. Ela substituiu o antigo popup de "Ajuda". Este documento explica como ela funciona e como escrever ou mudar páginas.

## O que é

Uma página no estilo de portais de documentação: **cabeçalho** com busca e abas por seção, **menu lateral** com as páginas da seção, **conteúdo** e o índice **"Nesta página"** à direita. Funciona em celular (o menu vira um painel lateral). É **pública**: qualquer pessoa, logada ou não, abre `/docs`. O botão no cabeçalho leva ao app (ou à entrada, se não há sessão).

O botão **Ajuda**, no menu da conta, e o link **Ajuda**, da página inicial, levam a ela.

## Onde fica

```
apps/web/src/docs/
├── nav.ts              # as seções e as páginas, com títulos em pt e en
├── markdown.ts         # separa a página em seções, cria âncoras, texto puro
├── content.ts          # carrega os arquivos .md sob demanda
├── search.ts           # índice e busca (sem acento, com ranking)
├── DocsPortal.tsx      # a tela: cabeçalho, menu, artigo, índice, busca
├── docs.test.ts        # testes de integridade do conteúdo
└── content/
    ├── pt/<seção>/<página>.md     # o guia completo, em português
    └── en/<seção>/<página>.md     # traduções (as que existirem)
```

As rotas são `/docs`, `/docs/:seção` (vai para a primeira página) e `/docs/:seção/:página`.

## Escrever ou editar uma página

1. **Edite** o arquivo `.md` em `content/pt/<seção>/<página>.md`.
2. Siga o formato:

   - A primeira linha é `# Título` (a tela usa o título do `nav.ts`, então essa linha é só uma referência).
   - Depois, um parágrafo de **introdução** (o *lead*, mínimo de algumas linhas).
   - Em seguida, seções com `##`. Cada `##` vira uma âncora (`#nome-da-secao`) e um item de "Nesta página".
   - Use `###` para subtítulos dentro de uma seção (não entram no índice).
   - Use **tabelas**, listas, `código` e citações (`> **Dica:** …`) para destacar avisos.

3. **Use os nomes exatos da interface** (por exemplo, **Conectar aplicativos**, **Enviar ao CRM**), os mesmos que o usuário vê no app, no idioma da página.
4. **Links entre páginas** usam o caminho absoluto: `[Sequências](/docs/prospeccao/sequencias)`. Âncoras: `/docs/prospeccao/sequencias#horarios-e-limites`. O teste quebra se o destino não existir.
5. **Escreva para quem usa**, não para desenvolvedores: sem jargão técnico, em frases curtas, com passos numerados e o que fazer quando algo dá errado.
6. Rode os testes da central: `pnpm exec vitest run --root . apps/web/src/docs`.

## Acrescentar uma página

1. Crie o arquivo em `content/pt/<seção>/<página>.md`.
2. Acrescente a entrada em `nav.ts`, dentro da seção (slug, título em `pt` e `en`, e o resumo de uma linha).
3. Rode os testes. Eles conferem que a navegação e os arquivos batem.

## Acrescentar uma seção

Acrescente o objeto na lista `DOC_SECTIONS` do `nav.ts`, com `slug`, `title`, `summary` e `pages`. As abas do cabeçalho e a página inicial são geradas da lista.

## Traduções

- Os **textos da própria tela** (botões, rótulos, "Nesta página") vão pelo **Lingui**, como todo o app: rode `intl:extract` e versione os 14 catálogos.
- O **conteúdo** das páginas **não** passa pelo Lingui. Fica em `content/<idioma>/`. Hoje: **`pt`** (completo) e **`en`** (parcial). Qualquer idioma que não seja português lê o guia em **`en`**; páginas sem tradução mostram o texto em **português**, com um aviso no alto.
- Para traduzir uma página, crie o mesmo arquivo em `content/en/<seção>/<página>.md`. Nada mais muda.

## Como a busca funciona

`search.ts` quebra cada página em **blocos** (um por `##`), normaliza o texto (minúsculas, sem acento) e, para uma consulta, exige que **todas as palavras** apareçam no bloco. A pontuação dá mais peso a palavras no **título da página** e no **título da seção** do que no corpo. É tudo no navegador, sem servidor, e o índice só é montado na primeira vez que a busca é aberta (`Ctrl K` ou `Cmd K`).

## Manter o conteúdo correto

- Quando um recurso mudar de nome ou de lugar, **procure o nome antigo** nas páginas: `grep -rn "Nome antigo" apps/web/src/docs/content`.
- Quando um texto da interface mudar, o catálogo do `pt-BR` mostra o nome novo. Atualize a página para igualar.
- O catálogo `apps/web/src/locales/pt-BR/messages.po` é a melhor fonte dos nomes dos botões e telas.
- Não prometa o que o app não faz. Em dúvida, descreva o comportamento que você **viu** na tela.
