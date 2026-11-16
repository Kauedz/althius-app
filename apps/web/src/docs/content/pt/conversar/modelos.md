# Modelos e respostas rápidas

O **modelo** é a inteligência artificial que faz o bot pensar e escrever. Você escolhe qual usar, quanto ele raciocina e quais modelos de apoio entram em cena. Tudo em **Configurações → Modelos**.

## Conectar um provedor

Em **Provedores**, toque em **Adicionar provedor** e escolha como se conectar:

- **Assinatura do ChatGPT ou do Claude:** toque em **Entrar**. O app abre um login seguro no site do serviço e usa a sua assinatura.
- **Chave de API:** cole a chave do provedor (OpenAI, Anthropic, OpenRouter, Ollama Cloud e outros) e toque em **Salvar**. Use **Testar chave de API** ou **Testar conexão** para conferir.
- **Servidor compatível com OpenAI:** informe a **URL do servidor** e, se precisar, a chave. O Althius adiciona `/v1` quando falta. Toque em **Encontrar modelos** para listar os do servidor, ou digite o **ID do modelo**.
- **Créditos do Althius:** sem chave nenhuma. O uso dos modelos passa a descontar dos seus créditos. Veja [Créditos, uso e cobrança](/docs/equipe/creditos).

Para remover, use **Desconectar**. Isso apaga a conexão de **todos** os espaços.

## Os modelos de cada função

Cada função usa um modelo escolhido por você:

| Função | O que faz |
| --- | --- |
| **Modelo principal** | Responde às conversas e executa as tarefas dos bots. |
| **Modelo de aprovação** | Decide as ações que você deixou em **Auto**. Veja [Aprovações](/docs/prospeccao/aprovacoes). |
| **Respostas rápidas** | Responde perguntas curtas e conversa leve. O resto continua no modelo principal. |

Em cada função, **Adicionar alternativo** inclui modelos de reserva, usados quando o principal está fora do ar ou atingiu um limite. Use as setas para mudar a ordem.

### Respostas rápidas

Um modelo pequeno e barato responde mensagens curtas (por exemplo *"ok, obrigado"* ou *"qual era o nome daquela empresa?"*) sem acionar o modelo principal. Mensagens que pedem uma ação, trazem arquivos, links ou código vão sempre para o modelo principal. Se você não escolher um modelo de respostas rápidas, tudo vai para o principal.

## O esforço de raciocínio

Modelos que sabem raciocinar aceitam uma escolha de esforço: **Mínimo**, **Baixo**, **Médio**, **Alto**, **Extra alta** ou **Máximo**. Quanto maior, mais cuidadosa é a resposta, e mais demora e custa. Você ajusta:

- no próprio campo de mensagem, para aquela conversa;
- no painel do bot, para aquele bot;
- em **Configurações → Modelos**, como padrão.

## Limites e opções avançadas

Em **Avançado**, ao conectar um servidor compatível, você ajusta:

- **Limite de contexto**: quanto texto o modelo lê de uma vez.
- **Máximo de tokens de saída**: o tamanho máximo de uma resposta.
- **Suporta imagens** e **Máximo de imagens por solicitação**.
- **Suporta raciocínio** e o **Esforço de raciocínio** padrão.
- **Cabeçalhos** extras, quando o servidor exige.

Modelos que não leem imagens aparecem com a marca **Não pode ler imagens**. Se você anexar uma imagem a um bot que usa um deles, o app avisa.

## Um modelo só para um bot

Cada bot pode ter o **seu** modelo, no painel dele. Em **Configurações → Modelos**, a lista **Modelos dos bots** mostra quais bots têm modelo próprio e permite **Usar o padrão do espaço** para todos de uma vez.

## Se algo falhar

Mensagens como *{provedor} atingiu o limite mensal da chave*, *negou o acesso a este modelo* ou *está sobrecarregado* vêm do provedor. O aviso diz quando o limite renova. Veja [Problemas comuns](/docs/ajuda/problemas).
