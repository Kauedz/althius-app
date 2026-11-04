# Modelos rápidos de código aberto (o "JEV")

Pesquisa feita em 4 de novembro de 2026. Os números de velocidade vêm dos próprios fornecedores ou de comparações isoladas; nenhum foi medido por nós. Antes de decidir, meça com os nossos prompts.

## O que é o JEV

Pelas fontes encontradas, **Jev** não é um modelo de conversa: é um modelo fechado da TypeSafe que só **decide**. Em vez de escrever texto, devolve uma escolha, um sim ou não, ou uma nota, em uma única passada, por isso é muito rápido. Não achei um projeto aberto chamado exatamente "JEV". Achei reimplementações abertas da mesma ideia:

- **FastJev** (MIT, no PyPI): interface de escolha, booleano e nota sobre modelos abertos fixados, rodando em Torch, vLLM, MLX e llama.cpp. Exige Python 3.10+, CUDA e uma única GPU.
- **SemIf** (antes OpenJev): adapta modelos abertos como Qwen3.5 para ler a decisão direto das probabilidades. Uma publicação diz 21 decisões sim ou não em um segundo numa GPU doméstica; não verificado.
- **Laya**: modelo de decisão que não gera texto, baseado em ModernBERT-large. Outros listados: Nimble, Kev, Rizzo Flow, Von e NanoJev.
- A técnica geral está num [guia do Towards Data Science](https://towardsdatascience.com/how-to-make-your-own-jev-model-from-an-open-llm/) e as alternativas num [comparativo do DataCamp](https://www.datacamp.com/zh/blog/top-open-source-jev-alternatives).

Fonte do PyPI: [fastjev](https://pypi.org/project/fastjev/).

## Onde isso serviria na Althius

Decisões curtas e frequentes, onde um modelo de conversa é caro e lento demais:

- Esta conta cabe no perfil de cliente ideal? (sim, talvez, não)
- Este sinal é relevante para a conta?
- A resposta do contato é interesse, objeção, pedido de parar ou fora do escritório?
- Esta mensagem pode ir ou deve esperar aprovação?

Nada disso gera texto. A regra do projeto continua valendo: julgar significado com um modelo, com rubrica versionada, calibrada com exemplos revisados, e tratar erro do juiz como "não qualificado", nunca como aprovado.

## Duas opções reais

1. **Classificador de decisão aberto** (FastJev, SemIf, Laya). Mais rápido e barato por decisão, roda em uma GPU própria. Custo: operar GPU e modelo, e a maioria é jovem e pouco testada em português.
2. **Modelo pequeno de conversa em provedor rápido**, pela conexão genérica de modelos que o app já tem (qualquer API compatível). Sem operar nada. Para velocidade pura, as comparações apontam a Cerebras na vazão e a Groq na latência, com modelos como gpt-oss, Qwen3, Gemma e Mistral Small. Fontes: [comparativo Groq e Cerebras](https://dev.to/gowtham21/groq-vs-cerebras-which-is-fastest-llm-inference-in-2026-29hj) e [ranking de provedores](https://costbench.com/best/fastest-llm-inference/).

## Recomendação

Não adotar um classificador agora. Hoje não há volume que justifique operar uma GPU. Caminho:

1. Começar com a opção 2, usando um modelo pequeno aberto pela conexão genérica, com o mesmo contrato dos outros julgamentos.
2. Montar de 50 a 100 exemplos revisados de decisão (ajuste, sinal, intenção de resposta) e medir acerto, latência e custo de dois ou três candidatos, incluindo Qwen3 e gpt-oss nos tamanhos pequenos.
3. Só se o volume crescer, testar um classificador aberto (SemIf ou Laya) contra esse mesmo conjunto, em português.

## Pendente

Escolher quais decisões entram primeiro e quem revisa os exemplos. Sem isso a comparação seria sobre o que o fornecedor diz, não sobre o nosso uso.
