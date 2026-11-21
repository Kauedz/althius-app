# Descoberta de empresas

A **Descoberta** acha empresas novas para a sua carteira. Você descreve quem procura (atividade, lugar, porte, sinais), o Althius busca nos dados da **Receita Federal** e em outras fontes, confere cada empresa e entrega uma lista para você revisar.

Abra em **Contas e Contatos → Descoberta**, ou peça ao bot: *"Ache 20 empresas de transporte rodoviário em Curitiba."*

## Fazer uma busca

1. Em **Buscar empresas**, descreva o que procura ou use os **Filtros**.
2. Informe a **quantidade exata de empresas** que quer.
3. Escolha qual **bot** executa a busca.
4. Toque em **Iniciar busca**.

Antes de rodar, o app mostra a **estimativa de créditos**. Só as empresas realmente entregues são cobradas, e o que não for usado volta para o seu saldo.

Quando você pede pela conversa, o bot roda a busca **em segundo plano**: você continua conversando, e ele avisa quando as empresas chegarem. Se a combinação de cargo e atividade parecer improvável, o app avisa antes e deixa você seguir mesmo assim.

## Os filtros

| Filtro | O que faz |
| --- | --- |
| **Atividade** | Por nome da atividade ou por **código CNAE**. Há **Atividades sugeridas**. **Contar CNAEs secundários também** amplia a busca. |
| **Localização** | **Estado**, **cidades**, **Brasil todo** ou uma área no **mapa**. **Cidades a excluir** tira cidades. |
| **Porte** | Do MEI às maiores, com opção de incluir todos os portes. |
| **Simples Nacional** | **Optante pelo Simples**, **Não optante** ou **qualquer**. |
| **Faturamento anual estimado** | Faixas de faturamento. |
| **Abertura** | A idade da empresa em anos, ou as datas de abertura. |
| **Matriz ou filial** | **Só matrizes** ou **Só filiais**. |
| **Tem telefone / Tem site** | Só empresas com esses dados. |
| **Nota mínima** | Pela avaliação no Google Maps, com um mínimo de avaliações. |
| **Sinal** | Só empresas com um sinal de compra específico. |
| **Cargos a procurar** | Para buscar empresas por vagas abertas de certos cargos. |

Os filtros em uso aparecem como etiquetas que você remove com um clique, e **Limpar** zera tudo.

## Revisar os resultados

Cada empresa chega com a **razão social**, o **local**, o **porte**, o **status** e um campo **Por quê**: o motivo de ela ter entrado na lista. Você pode **ver a lista** ou o **mapa das empresas encontradas** (cada ponto abre os detalhes).

Para cada empresa, escolha:

- **Enviar para Contas**: ela vira uma conta.
- **Dispensar**: some desta lista, mas pode voltar em uma busca futura.
- **Excluir**: nunca mais aparece (o CNPJ e as filiais ficam bloqueados). Para desfazer, abra **Empresas excluídas** e use **Permitir de novo**.

Dá para marcar várias e agir em lote. Empresas já em **Contas** aparecem marcadas.

### Quando a busca traz pouco

O Althius explica o que aconteceu: quantas listadas estavam **fechadas na Receita**, **fora do local**, **já no seu espaço**, **sem site** ou **abaixo da nota**. A última execução mostra esse **funil** etapa por etapa e aponta onde a busca mais perdeu empresas, para você saber qual filtro afrouxar. Ele também pode **ampliar para as cidades vizinhas** e dizer *"Também procurei em…"*.

## Buscas salvas

Para repetir uma busca, use **Salvar busca** e dê um nome. Em **Buscas salvas** você:

- **Executa** com um bot (**Executar com…**), e vê *"Última execução: N empresas novas"*;
- usa **Incluir empresas sem site** e **Incluir todos os portes** para ampliar;
- **Exclui** a que não precisa mais.

Nada é cobrado até a busca rodar. O bot também lista e roda buscas salvas pela conversa.

## Avisos importantes

- **Base da Receita.** Os dados vêm de uma base que o servidor importa da Receita Federal. Enquanto a primeira importação não termina (leva algumas horas), a Descoberta mostra o aviso *"A base da Receita Federal ainda está carregando"* e as buscas por atividade ainda não devolvem empresas. Se ela não cobre o estado que você escolheu, o app também avisa. Quem administra o servidor faz a importação.
- **Limite mensal.** Se o limite mensal de dados do seu espaço for atingido, o app mostra *"Limite mensal de dados atingido"*. As buscas voltam no mês seguinte ou quando o administrador aumentar o limite. Veja [Créditos, uso e cobrança](/docs/equipe/creditos).
- **LGPD.** Você é responsável por ter base legal para tratar dados pessoais das pessoas que adicionar.
