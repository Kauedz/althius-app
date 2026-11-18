# Marketing enxuto

O módulo **Marketing** reúne, em um único lugar e sob bandeiras de ativação configuradas no servidor, o calendário editorial, a leitura consolidada de campanhas pagas e os sinais de engajamento B2B vindos do Instagram.

Abra **Marketing** no menu da barra lateral quando pelo menos uma dessas funções estiver ativa no espaço.

## Calendário editorial e aprovações

Na aba **Calendário**, você organiza posts do Instagram e do LinkedIn por dia, semana ou lista e acompanha os canais conectados.

- Nenhum rascunho ou sugestão do bot sai publicado sem aprovação humana explícita na fila de [Aprovações](/docs/prospeccao/aprovacoes) ou diretamente no card do post.
- A edição de texto, horário ou mídia depois de aprovado limpa a assinatura de aprovação (`approvedHash`) e pede nova revisão antes de voltar para a fila de publicação.
- A publicação agendada só roda no worker quando o recurso de publicação está ligado pelo operador do espaço.

## Campanhas somente-leitura

Na aba **Campanhas**, você consulta o desempenho diário consolidado de Meta Ads, Google Ads e LinkedIn Ads conectados via [Aplicativos](/docs/conexoes/aplicativos).

- A leitura é estritamente somente-leitura: não altera lances, orçamentos nem status de campanhas.
- Valores monetários são separados por moeda para evitar somas inválidas entre contas em reais e dólares.
- O painel exclui o dia corrente em aberto nos totais padrão e limita sincronizações manuais para respeitar a cota dos provedores.

## Engajamento no Instagram (apenas empresas)

Na aba **Engajamento**, interações recentes em posts do Instagram são cruzadas com as contas da sua carteira e registradas como sinal em [Sinais](/docs/prospeccao/sinais).

- Pessoas físicas sem vínculo com uma empresa da carteira nunca viram leads automáticos de pessoa física.
- Perfis não vinculados aparecem apenas em fila técnica de revisão, com botão **Esquecer** (LGPD) que remove imediatamente o histórico e o cache do perfil no espaço.
- Os custos por execução e por mês possuem teto fixo e cada consulta passa por validação prévia do esquema de entrada dos provedores.

## Habilidades do bot

Sem sair do chat, o assistente pode usar as habilidades de texto para criar rascunhos de post para o LinkedIn, montar o plano semanal do calendário editorial e analisar campanhas usando os mesmos dados das abas da tela.
