# Althius: contexto e inteligência dos bots — registro

Plano: `docs/superpowers/plans/2026-10-31-althius-contexto-dos-bots.md`. Diagnóstico de origem: `2026-10-30-althius-inteligencia-contexto.md`.

## Causa medida

A estratégia padrão `retrieval` guardava só as **últimas 8 trocas** da conversa, qualquer que fosse a janela do modelo, e **não avisava** que havia turnos mais antigos. Numa conversa de 20 mensagens (cerca de 7 mil tokens) numa janela de 272 mil, as 5 primeiras mensagens já sumiam do que o modelo via, sem nenhum ponteiro para elas. O modelo só chegaria a elas se, por conta própria, resolvesse chamar `search_history` ou `read_history`, e nada lhe dizia que valia a pena. Isso bate com o sintoma: o bot responde algo que não tem a ver com a pergunta que ele mesmo fez antes.

Como foi medido: uma bateria offline (`packages/adapters/src/context-recall.test.ts`) com conversas de 20, 60, 200 e 600 turnos, janelas de 32 mil, 128 mil e 272 mil tokens, e um fato no turno 3. Antes da correção, 18 dos 48 casos falhavam, todos em `retrieval`; `current` passava em todos. As outras três hipóteses:
- janela assumida pequena demais: **descartada**; o catálogo dá 272 mil tokens (saída máxima 128 mil) para `openai-codex/gpt-5.6-luna`;
- resumo de compactação que perde o fio e modelo que ignora o contexto: **não medidas**, porque a causa acima já explica o sintoma. Voltam se o problema persistir depois desta correção.

## O que mudou

- **Log por chamada ao modelo** (`agent.context`), sem conteúdo: execução, estratégia, cache previsto, tokens estimados, mensagens descartadas, mensagens de histórico, janela e tokens de entrada e saída. Ligado na API e no worker.
- **O histórico recente passa a ocupar até 40% do orçamento de entrada**, em vez de 8 trocas fixas. Tem orçamento próprio, separado das etapas de ferramenta da execução, para uma mensagem nova no meio da execução não deslocar o prefixo em cache.
- **Aviso estável ao modelo** quando parte do histórico da conversa ficou de fora: "Earlier messages of this conversation are not shown here. Before answering anything that refers to what was said earlier, use search_history to find it and read_history for the exact text." Só aparece quando houve corte de histórico, nunca por encurtamento de resultados de ferramenta.
- Três testes antigos que codificavam o corte fixo de 8 trocas passaram a usar históricos mais longos; dois testes novos cobrem o aviso e o histórico que cabe inteiro.

## Verificado

- Bateria de recall (48 casos) e testes de contexto, runtime, executor, compactação e checkpoint do `packages/adapters`: 1589 testes verdes (um arquivo, `executor-start-timing`, falhou uma vez por `EBUSY` do OneDrive e passou isolado). Tipos do `adapters`, `api` e `worker` limpos.

## Não verificado

- **Uma conversa real com o bot do Kauê.** É o passo que falta: refazer a conversa que falhava (pergunta, resposta, pergunta de seguimento) e uma conversa longa com um fato no começo, e ler as linhas `agent.context` do log. O custo esperado é mais tokens de entrada em conversas longas (no máximo 40% da janela).
- Se o modelo, com o aviso, de fato busca o histórico quando precisa: o aviso só garante que ele sabe que existe.
- O caminho `cache-aware` com cache frio, que não foi alterado.

## Pendência

Memória do negócio (empresa, oferta, ICP, tom de abordagem) fica para o passo do ICP e do onboarding.
