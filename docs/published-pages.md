# Páginas e dashboards publicados (`PUBLISHED_APPS_ENABLED`)

Este recurso permite que assistentes publiquem dashboards ou páginas HTML estáticas geradas em sua pasta de trabalho para um link público sem login, mediante aprovação explícita (**Ask**).

## Segurança e isolamento de origem (E8)

- Cada página publicada é um snapshot imutável armazenado em `artifacts`, indexado em `published_pages` (com RLS por `spaceId`).
- A rota pública `GET /api/p/:slug` e `GET /api/p/:slug/*` aplica obrigatoriamente:
  - `Content-Security-Policy: sandbox allow-scripts` (origem opaca, **sem** `allow-same-origin`, impedindo leitura de cookies, `localStorage` ou chamadas autenticadas à API do app);
  - `X-Content-Type-Options: nosniff`;
  - `X-Frame-Options: DENY`;
  - `Referrer-Policy: no-referrer`;
  - `X-Robots-Tag: noindex, nofollow`.
- O publicador recusa arquivos executáveis (`.php`, `.sh`, `.exe`, etc.), impõe teto de 200 arquivos / 5 MB, e executa varredura com o redator de segredos antes de persistir qualquer arquivo.

## Origem separada recomendada em produção (Caddy)

Para isolar completamente o domínio dos apps publicados da sessão do app principal, use um subdomínio dedicado (por exemplo `pages.althius.com.br`).

1. Crie no DNS um registro `A` com o nome do subdomínio (`pages`) apontando para o IP do servidor. Com o `Caddyfile.prod`, deixe o proxy do Cloudflare desligado ("DNS only"), como no registro do app, para o Caddy emitir o certificado.
2. Depois que o nome resolver, defina no `.env` do servidor `PUBLISHED_APPS_ENABLED=true` e `PUBLISHED_APPS_ORIGIN=https://pages.althius.com.br`, e suba a stack de novo.

A mesma variável chega à API, ao worker (que montam o link da página) e ao Caddy: o `Caddyfile.prod` e o `Caddyfile.cloudflare.example` já têm um site para `PUBLISHED_APPS_ORIGIN` que só repassa `/api/p/*` para a API e responde 404 para o resto. Sem a variável, esse site fica em `https://pages.localhost`, um nome local que não pede certificado público. Não defina a origem antes do DNS existir: os links novos apontariam para um nome que não resolve.

Sem `PUBLISHED_APPS_ORIGIN`, as páginas continuam em `/api/p/*` no domínio do app, protegidas pela CSP de sandbox.
