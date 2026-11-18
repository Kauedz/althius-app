# Bots e conversas

Um **bot** é um assistente de IA com nome, instruções, memória, rotinas e histórico próprios. Quanto mais específico o papel de cada bot, melhor ele trabalha: um para pesquisar empresas, outro para escrever mensagens, outro para cuidar do CRM.

## A barra lateral

A lista de bots fica no alto da barra lateral. Cada linha mostra o avatar, o nome e o estado do bot:

| Estado | O que significa |
| --- | --- |
| **Trabalhando…** | O bot está executando uma tarefa. |
| **Aguardando na fila…** | A tarefa vai começar em instantes. |
| **Iniciando…** | O bot está acordando o computador ou a conexão. |
| **Precisa de uma resposta** | O bot fez uma pergunta e espera você. |
| **Precisa de você** | Ele pediu uma aprovação ou que você assuma a tela. |
| **Erro** | A última execução falhou. Abra a conversa para ver o motivo. |

Um ponto indica mensagens **não lidas**. O botão de minimizar recolhe a lista de bots, e a lupa abre a busca (veja [Arquivos, busca e atividade](/docs/conversar/arquivos)).

## Criar um bot

1. Toque em **Criar** na barra lateral e escolha **Novo bot**.
2. Dê um nome e confirme com **Criar**.
3. Abra o painel do bot e descreva *Para que serve este bot* e as instruções de trabalho.

O botão **Criar** também abre **Novo chat em grupo** e **Novo espaço privado**. Para criar um bot por importação, escolha **Importar um agente** e traga um agente do OpenClaw, do Hermes, do Grok Bot (quando habilitado, via prompt estruturado em JSON) ou de pastas locais de aplicativos no desktop. No aplicativo desktop, apenas os nomes das pastas detectadas são verificados; nenhum arquivo é lido antes de você escolher um aplicativo. O app avisa o que não pôde ser importado.

> **O Orbe.** É o bot principal. Ele nasce com o espaço, é onde as conversas novas começam e não pode ser arquivado nem excluído.

## Organizar os bots

Clique com o botão direito (ou toque nos três pontos) em um bot para abrir o menu:

- **Fixar / Desafixar**: os fixados ficam no alto, em **Fixados**.
- **Mover para** uma seção, ou **Nova seção**. Dá para **Renomear seção** e **Excluir seção**.
- **Marcar como Lido** ou **Marcar como Não Lida**.
- **Editar Perfil**: abre o painel do bot.
- **Duplicar**: cria uma cópia do bot.
- **Limpar conversa**: apaga as mensagens e interrompe o que está em andamento. O bot continua existindo.
- **Arquivar**: some da lista, mas o histórico fica guardado. Para trazer de volta, abra **Arquivado** e use **Restaurar**.
- **Excluir**: apaga o bot para sempre. Não dá para desfazer.

A barra lateral pode ser redimensionada arrastando a borda.

## O perfil do bot

Abra o painel do bot para ajustar tudo sobre ele:

| Campo | Para que serve |
| --- | --- |
| **Nome** e avatar | Como o bot aparece para você e para os outros. |
| **Para que serve este bot** | Uma descrição curta. É o que os outros bots leem sobre ele. |
| **Instruções** | O que ele deve fazer e como. Há um **histórico de instruções** com **Restaurar**. |
| **Modelo** | O modelo de IA deste bot, quando diferente do padrão do espaço. |
| **Raciocínio** | Quanto o bot pensa antes de responder (de **Mínimo** a **Máximo**). |
| **Escopo de memória** | **Isolado** (só este bot lembra), **Compartilhado** (todos os bots do espaço) ou o padrão do espaço. |
| **Voz** e **Leia as respostas em voz alta** | A voz do bot e se ele lê as respostas sozinho. |
| **Notificações** | Quando avisar: ao terminar ou ao precisar de você. |
| **Permissões** e **Ferramentas** | O que ele pode usar. Veja [Aprovações](/docs/prospeccao/aprovacoes). |
| **Computador** | Se o bot usa um computador privado. Veja [O computador do bot](/docs/conexoes/computador). |
| **Rotinas** | As tarefas agendadas dele. Veja [Rotinas](/docs/conversar/rotinas). |
| **Equipe** | Os bots que ele cria ou comanda, com **Gerenciar os bots que cria**. |
| **Permitir comunicação entre bots de espaços diferentes** | Libera conversa entre este bot e bots de outros espaços seus. |
| **Exportar** | Baixa o bot com instruções, memória, habilidades e rotinas. |

## O avatar

Em **Estúdio de avatar** você escolhe uma forma e uma cor. Há dois conjuntos: **Orbe** e **Planetas** (corpos celestes com olhinhos). Também dá para enviar uma imagem: arraste, solte ou cole.

## Bots que conversam entre si

Um bot pode mandar recado a outro bot do espaço, passar a vez em um grupo ou criar uma rotina que acorda outro. Você acompanha tudo na conversa e, para ver o que dois bots trocaram, abra a conversa entre eles.

## Notificações

Quando um bot termina, precisa de uma resposta ou para com erro, o Althius avisa: pelo som, por uma notificação do navegador e por um aviso na tela. O som e as notificações podem ser ajustados em **Configurações → Geral**.

Próximo passo: [O campo de mensagem](/docs/conversar/mensagem).
