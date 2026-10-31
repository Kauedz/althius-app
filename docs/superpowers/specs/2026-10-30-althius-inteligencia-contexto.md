# Althius: inteligência e contexto do bot — diagnóstico e proposta

Data: 2026-10-30. Pedido do Kauê: o bot perguntou ou respondeu uma coisa e, depois, respondeu algo totalmente diferente, como se tivesse perdido o contexto. Ele precisa lembrar e ser inteligente.

## O que foi verificado

- **Modelo.** Das 36 execuções gravadas, 34 usaram `openai-codex/gpt-5.6-luna` (a assinatura do ChatGPT por login) e 2 usaram `groq/openai/gpt-oss-120b`, que falharam. Quase tudo está numa só conversa.
- **Não é fila nem mensagem fora de ordem.** As execuções da conversa são sequenciais (nenhuma começa antes de a anterior terminar) e a tabela de mensagens de direcionamento está vazia.
- **Estratégia de contexto padrão: `retrieval`.** O histórico enviado ao modelo é cortado para caber na janela: os turnos recentes ficam e os antigos viram resumos que apontam para a fonte. O modelo só os recupera se chamar as ferramentas `read_history` e `search_history`. Compactação em lotes de 50 mensagens, com resumo de até 20 000 caracteres.
- **Há memória de longo prazo opcional** (Configurações, Memória), por provedores externos. Não foi verificado se algum está ligado neste espaço.

## O que não foi verificado

- O que o modelo recebeu de fato em cada execução: os logs não registram a decisão de contexto, e o conteúdo das conversas não foi lido.
- A janela de contexto que o app assume para `gpt-5.6-luna`.
- Se esse modelo chama `read_history` e `search_history` quando precisa.
- Se as respostas erradas vieram logo depois de uma execução longa (houve execuções de 5 e de 14 minutos).

## Hipóteses, da mais provável para a menos

1. O corte do histórico por `retrieval` tira do que o modelo vê o turno de que ele precisa, e ele não vai buscá-lo.
2. A janela assumida para o modelo é menor que a real, então o corte começa cedo demais.
3. Depois de uma execução muito longa, o resumo de compactação perde o fio da pergunta anterior.
4. O próprio modelo, com pouco esforço de raciocínio, ignora o contexto.

## Proposta para a fase de inteligência

1. **Tornar visível o que o modelo recebe.** Registrar, por execução e sem conteúdo, a estratégia, a janela, quantas mensagens foram enviadas inteiras e quantas resumidas, e os tokens. Sem isso, qualquer correção é palpite.
2. **Reproduzir offline.** Uma conversa roteirizada com perguntas que dependem de turnos antigos, medindo se o contexto montado ainda contém o que a resposta exige. A avaliação de sentido das respostas usa um juiz por modelo de linguagem com rubrica versionada e é opt-in, como manda o AGENTS.md.
3. **Corrigir a causa medida.** Candidatos: enviar o histórico inteiro quando ele cabe na janela real; ajustar a janela assumida; fazer o modelo buscar o histórico quando a pergunta o exige; ajustar a compactação.
4. **Memória do negócio.** Ligar um provedor de memória para o que o Althius precisa lembrar entre conversas: empresa, oferta, ICP e preferências de abordagem. Isso é parte do projeto 2.

Entrega esperada: o registro do passo 1 mostrando a causa, uma bateria de recall que falha antes e passa depois, e a correção.
