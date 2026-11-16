# Contas e Contatos

**Contas e Contatos** é a sua carteira: as empresas que você quer atender e as pessoas de cada uma. Abra pelo item de mesmo nome na barra lateral. A tela tem três abas: **Contas**, **Contatos** e **Descoberta** (veja [Descoberta de empresas](/docs/prospeccao/descoberta)).

## Contas

Uma **conta** é uma empresa. Você pode ver em dois formatos, no botão **Vista**:

- **Tabela:** uma linha por empresa, com colunas que você ordena e filtra.
- **Kanban:** colunas por etapa. Arraste o cartão para mudar de etapa, ou use **Mover para** no menu do cartão.

### As etapas

| Etapa | Quando usar |
| --- | --- |
| **Novo** | A empresa acabou de entrar na carteira. |
| **Em abordagem** | Há uma sequência ou contato em andamento. |
| **Respondeu** | Alguém da empresa respondeu. |
| **Reunião** | Uma reunião foi marcada ou aconteceu. |
| **No CRM** | A empresa e os contatos já estão no seu CRM. |
| **Ganho** | Virou cliente. |
| **Descartada** | Não vale seguir com ela. |

Você muda a etapa de uma conta no Kanban ou na tabela, e o bot também pode mudar quando você pede.

### Fit e calor

Duas marcas ajudam a decidir por onde começar:

- **Fit** diz se a empresa combina com o seu cliente ideal: **Fit confirmado**, **Fit não confirmado**, **Fit ainda não avaliado** ou **Não fit** (fora do perfil).
- **Calor** vai de 1 a 3 chamas. Cada coisa soma um ponto: **sinais recentes** (nos últimos 30 dias), **vários sinais** (3 ou mais) e **fit confirmado**. Passe o mouse na chama para ver o que a conta ganhou e o que falta. Uma conta **Não fit** fica limitada a 1.

### Colunas da tabela

**Empresa**, **Segmento**, **Etapa**, **Fit**, **Calor**, **Contatos**, **Último sinal** e **Último contato**. Clique no título para ordenar ou use **Ordenar por**. Alguns títulos têm um filtro por valores.

## Buscar e filtrar

- **Buscar contas** procura pelo nome.
- **Filtros** combina: **Fit** (ou **Não fit**), **Segmento**, **Sinais** (**Com sinais** ou **Sem sinais**) e **Contatos** (**Com contatos** ou **Sem contatos**).
- **Limpar filtros** (ou **Limpar busca e filtros**) volta ao total.
- O contador mostra *"X de Y contas"* quando há filtro.

## Criar uma conta

Há vários caminhos:

- **Nova conta**: informe **Nome**, **Segmento** e **Site**.
- **Adicionar empresa**, na Descoberta, para colocar uma empresa pelo CNPJ.
- **Pedir ao bot**: *"Pesquise 5 empresas de logística em Santa Catarina e cadastre."*
- **Importar CSV**: veja a seção a seguir.
- **Importar do CRM**: traz as empresas do **HubSpot**, **Pipedrive** ou **Salesforce** conectados. O app informa quantas eram novas e quantas já existiam, e importa em lotes (**Próximo lote**).

Antes de a primeira empresa virar conta, o app mostra um aviso sobre a **LGPD**: você é responsável pelos dados pessoais que adiciona e por ter base legal para eles. Marque **Concordar** para seguir.

> **Duplicadas.** O Althius não duplica: se a empresa já existe, o app completa os campos vazios em vez de criar outra.

## Importar e exportar

**Importar CSV** aceita um arquivo com até **1.000 linhas** e uma coluna **Empresa** ou **Nome**. O resultado diz quantas contas foram criadas, quantas já existiam e quantas foram recusadas, com a **linha** e o motivo (por exemplo, *E-mail inválido* ou *Site inválido*). Em Contatos, o mesmo vale para pessoas.

Para levar os dados embora, use **Exportar CSV** (tudo o que aparece com o filtro atual) ou **Exportar selecionados**. **Copiar e-mails** copia os e-mails da seleção.

## Selecionar várias

Marque as caixas na primeira coluna. A **barra de seleção** mostra *"N selecionados"* e as ações em lote, como **Exportar selecionados** e **Copiar e-mails**. **Limpar** desfaz a seleção.

## Arquivar e restaurar

**Arquivar** tira a conta da lista sem apagar o histórico, e pausa as sequências dela. Para ver as arquivadas, use o filtro **Arquivado**, e **Restaurar** devolve a conta. Contas excluídas na Descoberta ficam em **Empresas excluídas**.

## Contatos

A aba **Contatos** lista as pessoas de todas as contas, com **Nome**, **Empresa**, **Cargo**, **E-mail**, **Telefone**, **LinkedIn** e **Canais**. O selo **Sugerido** marca quem um bot sugeriu e você ainda não aceitou.

- **Novo contato:** informe conta, nome, cargo, e-mail, telefone e LinkedIn.
- **Editar contato:** você pode ter **vários** e-mails, números e perfis para a mesma pessoa. Todo número serve para ligar e para o WhatsApp.
- **Excluir contatos:** o histórico com eles continua na empresa, e os passos de sequência que ainda esperavam por eles são pulados.

Para entender como cada pessoa se encaixa na compra, veja [Comitê de compra e enriquecimento](/docs/prospeccao/comite).

## Abrir uma conta

Clique no nome da empresa para abrir a página dela: [A página da conta](/docs/prospeccao/conta).
