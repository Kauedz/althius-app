# Rotinas

Uma **rotina** é uma tarefa que o bot faz sozinho: no horário, quando algo muda ou quando um evento acontece. É assim que o Althius vigia sinais, atualiza a carteira e prepara o seu dia sem você pedir.

## Criar uma rotina

Há dois jeitos:

- **Pela conversa.** Peça: *"Toda segunda de manhã, revise as contas quentes."* O bot cria a rotina e mostra para você.
- **Pelo painel do bot.** Em **Rotinas**, toque em **Criar rotina**, dê um nome e preencha:
  - **O que esta rotina deve fazer a cada execução?** A instrução que o bot recebe, em linguagem normal.
  - **Quando executar**: o gatilho (veja abaixo).
  - **Modelo**: o modelo de IA da rotina, se for diferente do padrão do bot.

Toque em **Execução de teste** para rodar uma vez agora e ver o resultado antes de ativar.

## Os gatilhos

| Gatilho | Quando dispara |
| --- | --- |
| **Em horário programado** | Em um horário fixo. Veja a próxima seção. |
| **Quando algo mudar** | Quando uma coisa que o bot monitora muda: o resultado de uma ferramenta de um aplicativo conectado, a saída de um comando, ou arquivos e pastas do computador. Você escolhe **Verificar a cada** quantos minutos. |
| **Quando um webhook disparar** | Quando outro sistema envia um aviso para o endereço da rotina. Use **Rotacionar chave** para trocar a chave de acesso. |
| **Evento de mensagem** | Quando o bot recebe uma mensagem verificada do Slack ou do Teams, depois de ligados em Mensageiros. |
| **Eventos de ferramentas** | Eventos do Git, issues do Linear, incidentes do PagerDuty e alertas do Sentry, quando o serviço está conectado. |

Uma rotina pode ter **vários gatilhos**. Toque em **Adicionar gatilho**. Para tirar um, use o botão de remover do gatilho.

## Horários

Em **Quando executar → Em horário programado**, escolha **Com que frequência**:

- **A cada hora**
- **Todos os dias**, na **Hora do dia**
- **A cada semana**, nos **Dias da semana** que quiser (há atalhos para *Dias da semana* e *Fins de semana*)
- **A cada mês**, em um dia do mês
- **Intervalo**: a cada N minutos, horas ou dias
- **Uma vez**: uma data e hora no futuro
- **Avançado**: uma expressão cron, para quem prefere

Os horários seguem o **fuso horário** da sua conta, em **Configurações → Geral**.

## Acompanhar

- **Histórico de execuções:** cada rodada fica registrada, com **Detalhes**. Se não houve novidade, o bot pode **publicar "Sem alterações" no chat** (ligue essa opção na rotina) ou ficar em silêncio.
- **Pausar:** o interruptor **Ativo** liga e desliga. Uma rotina pausada aparece como **Pausado**.
- **Atividade:** a lista **Atividade** da barra lateral mostra o que está rodando agora. Veja [Arquivos, busca e atividade](/docs/conversar/arquivos).
- **Falhas:** se uma verificação falha, o app mostra *Falha na verificação* com o motivo.

## Rotinas de sinais

Quando você começa a monitorar um sinal em **Sinais**, o Althius cria uma rotina para ele. Elas aparecem na sua lista de rotinas com o nome do sinal. Veja [Sinais](/docs/prospeccao/sinais).

## Boas práticas

- Dê uma instrução específica e um resultado esperado (*"registre só o que for novo"*).
- Para tarefas diárias, prefira horário comercial, para a resposta chegar quando você está olhando.
- Comece com **Execução de teste** e só depois deixe agendado.
- Cada execução pode gastar créditos de dados e uso de IA. Veja [Créditos, uso e cobrança](/docs/equipe/creditos).
