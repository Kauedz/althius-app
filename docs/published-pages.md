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

Para isolar completamente o domínio dos apps publicados da sessão do app principal, configure um subdomínio dedicado (por exemplo `pages.althius.com.br`) apontando para `/api/p/*` e defina `PUBLISHED_APPS_ORIGIN=https://pages.althius.com.br` no ambiente da API e do worker.

Exemplo de bloco Caddy (aplique apenas quando desejar publicar com origem dedicada):

```caddyfile
pages.althius.com.br {
    @published path /api/p/*
    reverse_proxy @published api:3100
    respond 404
}
```
