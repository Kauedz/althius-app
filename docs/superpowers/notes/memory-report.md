# Memória, cofre e persistência (bloco 5)

Pergunta de partida: depois de meses de uso, o cliente perde contexto?

## Como a memória funciona hoje

- **Memória embutida:** tabelas `memory_documents` e `memory_revisions` no Postgres. Cada documento tem espaço (`spaceId`), escopo (`bot` ou `user`), caminho, conteúdo e revisão numerada; toda edição guarda a revisão anterior. Nada é apagado por tempo.
- **Provedores externos opcionais:** Honcho, Supermemory e Serenity, escolhidos por workspace em `space_memory_configs`, com a chave guardada como segredo cifrado. O padrão de escopo é `isolated`.
- **O que entra no prompt:** `loadAgentMemoryContext` junta os documentos do bot e do usuário e limita o total a **32 KiB**, do mais recente para o mais antigo. Quando estoura, o que sobra é cortado.

## Onde está o risco real

Os dados não se perdem, mas **o que o bot enxerga encolhe com o tempo**. Passados os 32 KiB, as memórias mais antigas simplesmente deixam de entrar no prompt, mesmo que sejam as mais importantes (a oferta, o ICP, o tom da empresa). Quem escreveu pouco e há pouco tempo não percebe; quem usa há meses vai perceber.

## Proposta

1. **Cofre (vault) fixado.** Um documento pode ser marcado como fixo: entra sempre no prompt, antes do corte por data, com um teto próprio (por exemplo 8 KiB). Serve para ICP, oferta, objeções, tom de voz e regras da empresa. É o "Save to Vault" que você descreveu.
2. **Busca em vez de despejo.** O resto da memória deixa de ser despejado por ordem de data e passa a ser consultado por uma ferramenta de busca sobre os documentos, só quando o bot precisa.
3. **Resumo periódico.** Memórias antigas de baixo uso são condensadas em um documento de resumo, mantendo as revisões originais. Nada é apagado.
4. **Exportação.** Já existe exportação de conta; incluir a memória e o cofre no pacote garante que o cliente leve o contexto embora.

## Provedores externos

Honcho, Supermemory e Serenity resolvem a busca e o resumo por conta própria, mas mandam o conteúdo do cliente para um terceiro. Pela regra do projeto ficam opcionais. Para a Althius, como serviço operado por você, a recomendação é **começar com a memória embutida mais cofre e busca**, e só adotar um provedor se a qualidade da busca se mostrar insuficiente.

## Feito: cofre (item 1)

Sem coluna nova: todo documento de memória com caminho sob `vault/` é o cofre. `loadAgentMemoryContext` lê o cofre primeiro, com teto próprio de 8 KiB (e no máximo metade do orçamento), e só depois as notas por data. O bot grava no cofre pela ferramenta que já existe, `save_shared_memory`, com um caminho como `vault/oferta.md`; a descrição da ferramenta explica quando usar. Falta o botão "Salvar no cofre" na interface.

## Feito: busca (item 2)

A ferramenta `search_memory` procura por palavras nos documentos do bot e nos compartilhados, mesmo os que já não cabem no contexto. A busca do armazenamento deixou de exigir a frase inteira: pontua por quantas palavras da pergunta o documento contém e devolve os 8 melhores com um trecho. É busca lexical, sem embeddings; se a qualidade não bastar, o caminho é um provedor semântico.

## Feito: resumo (item 3)

Sem agendador novo: a skill embutida "Memory upkeep" ensina o bot a condensar notas antigas em documentos sob `summaries/`, sem tocar no cofre e sem apagar as originais. Para rodar sozinha, basta uma rotina que a invoque (por exemplo semanal). Limite: o bot encontra notas por busca de palavras, então o resumo cobre os temas que ele pesquisa; uma varredura completa exigiria uma ferramenta de listagem de documentos.

## Decisão pendente (sua)

Criar a rotina semanal do resumo, e decidir se vale uma ferramenta de listagem de documentos.
