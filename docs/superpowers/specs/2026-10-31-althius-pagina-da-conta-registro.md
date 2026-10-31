# Althius: página da conta — registro

Plano: `docs/superpowers/plans/2026-10-31-althius-pagina-da-conta.md`. Executado em 2026-10-31.

## O que ficou

- **Rota e cabeçalho:** `/app/contas/:id`, aberta pelo nome da empresa na tabela e no Kanban. O link de volta devolve à lista com os filtros de onde veio (`state.from`), ou à lista simples quando a página foi aberta pelo endereço. Cabeçalho com logo de iniciais, site (`rel="noopener noreferrer"`), segmento, Quente, Fit e "Criada por". Conta de outro espaço, ou que não existe, mostra "Conta não encontrada"; conta arquivada abre em leitura com um aviso curto e o botão Restaurar. API: `accounts.get`.
- **Sinais:** o mais recente em destaque e o histórico abaixo, com Válido/Expirado (30 dias), data e fonte. API: `signals.list`.
- **Contatos:** a tabela de contatos sem a coluna Empresa e o botão Novo contato já na conta.
- **Interações:** tabela `target_interactions` (migração `20261110120000_target_interactions`, com segurança por linha), `interactions.list` e `interactions.create`, ferramentas dos bots `interaction_add` e `interaction_list` (só leitura), linha do tempo com formulário (tipo, contato opcional, observação). A coluna **Último contato** da tabela de contas mostra a data da interação mais recente ou "Nunca".
- **Comitê de compra:** colunas anuláveis `committeeRole` e `committeeStatus` em `target_contacts` (migração `20261111120000_target_contact_committee`), `contacts.decide`, e `contact_add` aceita `committeeRole`, com o que a pessoa chega como sugestão para aceitar ou descartar. A seção mostra os sugeridos com Aceitar e Descartar e os demais por papel (Decisor, Influenciador, Campeão, Outros).
- **Receita Federal:** colunas `legalIdentifier` e `registryData` em `target_accounts` (migração `20261112120000_target_account_registry`), `normalizeCnpj` com os dígitos verificadores, a interface `CompanyRegistryProvider` e o adaptador `BrasilApiRegistry` (`packages/adapters/src/company-registry.ts`), `accounts.refreshRegistry`. Sem CNPJ a seção pede o número; com dados mostra razão social, nome fantasia, situação, CNPJ, abertura, atividade principal e local, e o botão Atualizar.
- **Textos novos:** todos com tradução pt-BR (0 faltando).

## Rulings

- Quem foi cadastrado à mão (`committeeStatus` nulo) conta no comitê na hora: aparece no grupo "Outros" e na pilha de avatares. Só a sugestão ainda não aceita fica de fora da contagem.
- Um contato descartado continua na tabela, para o mesmo e-mail não ser sugerido de novo, mas sai de todas as listas e contagens. `contacts.decide` só vale para uma sugestão; uma decisão já tomada não é reaberta.
- Interação não entra em conta arquivada (a API recusa e o formulário some). O contato da interação tem que ser da mesma conta.
- A Receita guarda só os campos básicos. O quadro societário, os CNAEs secundários e o custo em créditos do protótipo ficaram de fora, porque a BrasilAPI é gratuita e o produto ainda não tem créditos.
- O adaptador da Receita é importado de forma estática: é código nosso, sem SDK de fornecedor, então não há pacote opcional para carregar sob demanda. `RouterDeps.companyRegistry` troca o provedor nos testes.
- O formulário de interação não tem campo de data: vale agora. A API aceita `occurredAt` para os bots.
- Testes de banco: só os arquivos novos de Postgres (`accounts-interactions` e `accounts-committee`), com o `.env` carregado à mão; nenhuma suíte inteira.
- O `prisma format` realinhou colunas do schema inteiro, então o diff de `schema.prisma` é maior que a mudança.

## Achado na verificação em navegador

- A BrasilAPI responde 403 a um cliente sem nome. O `fetch` do Node não manda `User-Agent`, então a consulta real falhava mesmo com todos os testes verdes. O adaptador agora manda `User-Agent: Althius/1.0`, com um teste que fixa isso.

## Verificado

- Testes do web, contratos, db, API e adaptadores de conta e de Receita verdes; tipos limpos em contracts, db, adapters, api e web; Biome limpo.
- Testes de Postgres novos verdes (isolamento por espaço, último contato derivado, aceitar, descartar e e-mail descartado).
- No navegador, com a API local e a conta de teste: abrir a conta pela tabela, criar um contato, receber uma sugestão de decisor, aceitar, registrar uma interação e consultar um CNPJ sem cadastro (a tela mostrou a mensagem de falha).
- A consulta real à BrasilAPI, com o `User-Agent`, devolveu 200 pelo Node; a resposta mapeada em teste com respostas inventadas.

## Não verificado

- A seção Receita Federal preenchida, no navegador: depois do ajuste do `User-Agent` o proxy do Vite passou a responder 502, porque a máquina ficou sem memória com pilhas de desenvolvimento antigas ainda de pé (dezenas de processos `node`, `tsx` e `vite` órfãos). Não consegui encerrá-los daqui.
- Celular e tema escuro nesta página.
- A página lado a lado com o protótipo.
- A coluna Último contato com muitas contas, e a ordenação "Último contato" do protótipo (não feita).

## Fora, e a dependência

- Página da sequência dentro da conta, e "Criar sequência": dependem das sequências.
- Enviar ao CRM e Buscar sinais de novo: planejados na próxima etapa.
