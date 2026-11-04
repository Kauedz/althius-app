# Auditoria de skills (bloco 3)

## O que existe hoje

- **Skills embutidas** (`packages/adapters/src/builtin-skills.ts`): eram duas, Interrogate e Go-to-market.
- **Marketplace de plugins** (`packages/adapters/src/plugin-marketplace.ts`): lê ao vivo dois registros públicos, Cursor (`cursor/plugins`) e xAI (`xai-org/plugin-marketplace`). É daí que vêm itens como "Grok Voice". Nenhum deles foi escolhido para vendas, então o catálogo mistura de tudo.

## O que mudou

Quatro skills embutidas novas, todas de receita e sem conteúdo de conta: Account research, Call prep, Objection handling e Follow-up. Ficam junto de Go-to-market e Interrogate.

## Decisão pendente (sua)

O catálogo externo precisa de curadoria. Opções:

1. **Registro próprio da Althius (recomendado).** Um repositório privado com `marketplace.json` só com o que serve a vendas. Troca-se a lista `REGISTRIES` por essa fonte. Controle total, nada incongruente aparece, e cada cliente pode receber um subconjunto.
2. **Lista de permissão sobre os registros atuais.** Mantém Cursor e xAI, mas só exibe nomes aprovados. Mais rápido, porém depende de nomes de terceiros que mudam.
3. **Desligar o marketplace** e ficar só com as skills embutidas até o registro próprio existir.

A opção 1 também resolve a ideia de um catálogo no estilo Grokbot e de skills por workspace. Dizendo qual, eu implemento.

## Decisão aplicada

Os registros públicos (Cursor e xAI) agora só aparecem se `PLUGIN_MARKETPLACES` os listar (`cursor`, `xai`). Por padrão a lista fica vazia: valem as skills embutidas e os plugins que um admin aprovou. Um registro próprio da Althius continua sendo o caminho recomendado para ter uma vitrine de vendas; quando existir, entra como mais uma entrada nessa mesma lista.
