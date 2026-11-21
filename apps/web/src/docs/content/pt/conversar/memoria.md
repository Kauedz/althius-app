# Memória, cofre e habilidades

Os bots lembram do que importa entre uma conversa e outra. Esta página explica **onde** cada coisa fica guardada e como você controla o que eles sabem.

## Os três lugares da memória

| Lugar | O que guarda | Quem lê |
| --- | --- | --- |
| **Memória do bot** | Fatos duradouros que o bot anotou: preferências, nomes, decisões. | O próprio bot (ou todos os bots do espaço, se o escopo for compartilhado). |
| **Base do espaço** | Documentos e anotações do espaço, escritos por você ou pelos bots. | Todos os bots do espaço. |
| **Cofre** | Os documentos da base que ficam **sempre** à vista. | Todos os bots, em toda conversa. |

> **Por que o cofre existe.** Só as anotações mais novas cabem no que o bot lê a cada vez. Tudo o que precisa valer sempre, como seu cliente ideal, sua oferta, o tom de voz e as regras, deve estar no cofre. O resto continua pesquisável: o bot busca por palavras mesmo as notas que não cabem mais.

## Escopo da memória do bot

No painel do bot, **Escopo de memória** define quem enxerga o que ele aprende:

- **Isolado:** só aquele bot lembra.
- **Compartilhado:** todos os bots do espaço lembram.
- **Padrão do espaço:** segue o que o espaço definiu. Você muda o padrão em **Configurações → Memória → Escopo padrão**.

## Mexer na base do espaço

Abra **Configurações → Espaço** (ou a seção de conhecimento do espaço) e use:

- **Criar documento**: escreva um documento novo. Cada documento tem **Pré-visualização**, **Editar**, **Exportar** e **Excluir**.
- **Adicionar ao cofre** / **Remover do cofre**: o ícone de cofre no documento move ele para dentro ou para fora do cofre.
- **Sugestões pendentes**: quando um bot propõe uma mudança (por exemplo, atualizar o seu cliente ideal), ela aparece aqui. **Aprove** para gravar no cofre ou **Dispense**.
- **Restaurar template**: volta um documento padrão ao texto original.
- **Exportar base de conhecimento**: baixa tudo.

Só **proprietários e administradores** do espaço editam os documentos do cofre. Os outros membros veem em modo **somente leitura**.

### O mapa da empresa

A tela inicial do espaço traz um mapa com o que o Althius sabe do seu negócio: **ICP** (perfil de cliente ideal), **Persona**, **Produto**, **Setor**, **Dores**, **Empresas ideais** e **Fora do alvo**. Um indicador de **Onboarding** mostra o quanto já foi preenchido. Toque em **Começar com o Orbe** (ou **Continuar com o Orbe**) para o bot conduzir você pelas perguntas.

## Manutenção semanal

Com **Manutenção semanal** ligada, um bot resume as notas antigas e revisa o perfil da empresa toda semana. Ele **nunca** edita o cofre sozinho: propõe, e você aprova em Sugestões pendentes.

## Provedores de memória (avançado)

Em **Configurações → Memória → Avançado** dá para conectar um serviço externo de memória (como Honcho, Serenity ou Supermemory), para os bots guardarem e buscarem fatos pelo significado, além do arquivo de memória padrão. Só o dono do espaço configura isso.

## Habilidades

Uma **habilidade** é uma receita que o bot segue para uma tarefa que se repete. O Althius já traz habilidades prontas, marcadas como **Integrado**:

| Habilidade | Para que serve |
| --- | --- |
| **Pesquisa de conta** | Dossiê da empresa antes da abordagem: fit, sinais, comitê e ângulo. |
| **Preparação de ligação** | Roteiro de uma página: meta, perguntas e próximo passo. |
| **Proposta comercial** | Monta a proposta a partir da conta, do comitê e da conversa. |
| **Follow-up** | Reengaja um prospect quieto com algo novo, não com uma cobrança. |
| **Objeções** | Entende, reenquadra e propõe um próximo passo. |
| **Ata de reunião** | Transforma notas ou transcrição em ata, tarefas e follow-up. |
| **Previsão de pipeline** | Relatório semanal: funil, contas paradas, risco e próximos passos. |
| **Estratégia de entrada no mercado** | Plano de como entrar em um segmento. |
| **Manutenção da memória** | Resume notas antigas e revisa o perfil da empresa. |
| **Post de Instagram** | Post ou carrossel 4:5 com prévia e aprovação. |
| **Post de LinkedIn** | Post ou artigo B2B salvo para você aprovar. |
| **Calendário editorial** | Planeja a semana de posts no Instagram e no LinkedIn. |
| **Analisar campanhas** | Lê as métricas de anúncios sem mexer em orçamento. |
| **Planilha rápida** | Gera planilhas CSV ou XLSX formatadas. |
| **Planilhas** | Lê, limpa e analisa a planilha que você enviou, com totais conferidos. |
| **Converter planilhas** | Converte entre CSV, XLSX, JSON e Parquet sem perder dados. |
| **PDF** | Lê, resume e cria PDFs, e mostra páginas como imagem. |
| **Documentos Word** | Lê e cria documentos .docx que você continua editando. |
| **Criar imagem** | Gera uma imagem a partir de um briefing, quando a geração de imagens está ligada no espaço. |
| **Criar site** | Monta uma página ou site estático com componentes prontos e publica quando você pede. |
| **Dashboards publicados** | Páginas com gráficos e tabelas, publicadas em link quando você pede. |
| **E-mail frio** | Primeiro e-mail curto e pessoal, com um só pedido. |
| **Battlecard de concorrente** | Comparativo honesto contra um concorrente, com respostas a objeções. |
| **Estudo de caso** | Transforma um cliente real em case: problema, solução e resultado. |
| **Briefing de campanha** | Público, mensagem, canais, metas e prazos de uma campanha. |
| **Tarefas e lembretes** | Organiza pendências com prazo e lembretes agendados. |

**PDF**, **Documentos Word**, **Planilhas** e **Criar site** usam o [computador do bot](/docs/conexoes/computador). Sem ele, o bot avisa e trabalha com o texto que você colar.

Para usar, digite `/` no campo de mensagem e escolha. Para ver, criar, editar ou apagar as suas, abra **Habilidades** no menu da conta.

- **Nova habilidade:** descreva o que a receita faz. O bot também cria habilidades quando você pede ou quando você o **ensina** (veja [O computador do bot](/docs/conexoes/computador)).
- **Plugins:** coleções de habilidades prontas, de fora. Você adiciona e remove pelo mesmo lugar. Remover um plugin remove de todos os espaços, e o app pede confirmação.

## Pendências do bot

Em **Trabalho aberto**, o bot lista o que ficou pendente (por exemplo *"voltar nesta conta na sexta"*). Você adiciona itens, **Conclui**, **Reabre** ou **Remove**.
