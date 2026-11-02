# Althius: visual do protótipo nas telas do app — registro

Plano: `docs/superpowers/plans/2026-11-02-althius-visual-do-prototipo.md`. Executado em 2026-11-02, a partir das nove imagens que o Kauê mandou e do protótipo em `AppAlthius/projeto-althius-frontend/src`. A estrutura do app ficou como estava (bots no topo da barra, módulos fixos embaixo, páginas dentro de `ModulePage`); mudou o visual e a página da sequência. Sem push.

## O que ficou

- **Cabeçalho dos módulos** (`module-page.tsx`, `module-icons.ts`): ícone do módulo mais título leve, em maiúsculas, no degradê da marca (`text-brand-gradient`, do rosa `primary` ao laranja do novo token web `brandWarm`, `#FD6D1F`). Os estados vazios de Aprovações, Sequências e "Meus sinais" são escritos à mão (`font-hand`, Indie Flower); a fonte já estava instalada, então não entrou dependência.
- **Logo da empresa** (`CompanyMark` em `account-parts.tsx`): o ícone do site da empresa, ou as iniciais enquanto não há. Aparece na tabela, no Kanban, na página da conta, nas linhas e cartões de sequência e em "Últimas empresas detectadas". Uma sequência passou a carregar `accountDomain`. Reaproveita o `useLinkFavicon` que já existia: o servidor busca e guarda o ícone (com proteção SSRF e cache), e o navegador nunca fala com o site nem com serviço de ícones. É diferente do que o protótipo faz (SVG, Google, `/favicon.ico` direto do navegador), de propósito: o Google ficaria sabendo quais domínios o Kauê acompanha.
- **Sinais** (`apps/web/src/pages/signals/`): capa do "Sinal da semana" (um tipo do catálogo que ainda não é monitorado, escolhido pela semana ISO) ao lado das "Últimas empresas detectadas" (as quatro contas com sinal mais recente); números do workspace (sinais ativos, contas quentes, sequências em andamento) e a lista de monitores com Pausar e Retomar; prateleiras 3D "Para o seu nicho" (sem nicho, o que vale para todos; com nicho, o que o lista), "Mais ativados" (só aparece com monitor ativo) e uma por família. Clicar num card abre um diálogo com agenda e bot, e o fluxo de criar a rotina `Signal · …` é o de antes. As quatro capas são as do protótipo.
- **Variáveis** (`packages/contracts/src/sequence-variables.ts`): `{{primeiro_nome}}`, `{{empresa}}` e as outras sete do protótipo, numa função única usada pela pré-visualização e pelo envio. `dispatchDueSteps` preenche assunto e texto antes de enviar; um passo cuja variável não tem valor (ou não existe) fica retido, nunca sai com as chaves.
- **Lista de Sequências**: linhas com a empresa, o nome (que leva à página), passos e próximo passo, com as decisões na própria linha; botão "Nova sequência" (conta, nome e primeira mensagem; nasce como proposta e abre a página dela). Os cartões de Aprovações continuam mostrando os passos e levam à mesma página.
- **Página da sequência** (`/app/sequencias/:id`): cabeçalho com a empresa, nome, estado e as decisões; a regra de pausa numa linha; participantes; lista de passos à esquerda com a espera entre eles e "Adicionar passo"; editor à direita com abas de canal, contato, espera, assunto, barra de variáveis (insere no campo usado por último, na posição do cursor) e a pré-visualização viva de como chega, em e-mail, WhatsApp ou LinkedIn, com as variáveis preenchidas marcadas e as sem valor marcadas como faltando. Subir, descer, excluir e renomear; "Salvar" manda todos os passos de uma vez e fica desligado até tudo estar escrito; enquanto há mudança não salva as decisões do cabeçalho ficam desligadas. Depois de decidida a sequência fica só para leitura, com a pré-visualização. Se o salvamento falha porque alguém decidiu antes, a tela relê e mostra o aviso padrão.

## Decisões

- **Pré-visualização sempre à vista**, embaixo do editor, em vez de uma chave Editar e Pré-visualizar: nada para alternar e menos texto.
- **Um só editor**: o editor inline dos cartões saiu (Aprovações, página da conta); editar é na página da sequência. O nome virou um campo no cabeçalho quando a sequência é uma proposta.
- **Pré-visualização com tokens semânticos**, sem as cores de marca do WhatsApp e do LinkedIn do protótipo.
- **Subtítulos de página** do protótipo ("Acontecimentos que indicam…") ficaram de fora pela regra de texto mínimo. Se o Kauê os quiser, é uma linha por página.
- `act` e `edit` de `useSequences` releem a lista também quando falham.

## Texto novo da interface

"Signal of the week", "See the signal", "Latest companies detected", "Live", "No company detected yet", "Active signals", "Hot accounts", "For your niche", "Most active", "Back in …", "Forward in …", "N active monitor(s)", "New sequence", "Account", "Channel", "Create", "N step(s)", "Next: …", "Any reply from this account pauses the whole sequence for human review.", "Sequence not found", "Add step", "New step", "Step N of M", "Move up", "Move down", "Delete step", "Wait N business day(s)", "N business day(s)", "business days after the step before", "N contact(s)", "How it arrives", "Discard", "Sent". Todos com pt-BR preenchido (0 faltando).

## Verificado

- Testes novos e atualizados em cada tarefa, sempre vistos falhar antes de passar: tokens e cabeçalho, logo, vitrine de Sinais, variáveis e despacho, lista e "Nova sequência", página da sequência.
- Tipos limpos em contracts, db, api, adapters e web; Biome limpo nos arquivos tocados.
- O Vite serve todos os módulos novos e o CSS compilado traz `text-brand-gradient`, `--brand-warm` nos dois temas e as classes das prateleiras.

## Não verificado

- **Nada foi visto no navegador.** O navegador embutido não tem sessão (cai no login) e eu não uso a conta do Kauê. Falta conferir, em tema claro e escuro e na largura do celular: o degradê do título, as capas e as prateleiras 3D (inclusive com movimento reduzido), o logo das empresas (depende de o servidor alcançar os sites), a página da sequência e a pré-visualização.
- Salvar uma sequência pela tela e criar uma pela mão não foram exercitados contra a API real, só contra a API simulada.
- Um envio real com variáveis (depende da Unipile, ainda sem conta).

## O que ficou de fora

- **Regras de envio** (item 5 do escopo aprovado): janela de dias e horários, máximo diário, intervalo, fuso, "WhatsApp: 0 de 20 hoje" e "Ativar de novo". Pedem colunas novas e o envio respeitando as regras.
- Anexos, destino real do contato, condição "depois do envio de outro passo" e a escolha de LinkedIn entre convite, mensagem e InMail.
- Página própria de cada tipo de Sinal, "Descobertas" e Sinais exclusivos do protótipo.
- Se uma pessoa edita uma proposta enquanto um bot reescreve os passos, vale a última gravação.
