# Painel do operador

Esta página é para **quem administra o servidor do Althius**: o operador. Se você só usa o app, pode pular.

## Quem é operador

Operadores são as pessoas cujo **e-mail está na lista de administradores** do servidor (a configuração `ALTHIUS_ADMIN_EMAILS`) **e** que já **verificaram o e-mail**. Um e-mail na lista que ainda não foi confirmado **não** vira operador.

Quem não é operador **não vê** as telas abaixo. Se tentar abrir o endereço de uma delas, é levado de volta ao app. Mesmo chamando a API diretamente, o servidor recusa com *"Admins only"*.

> **Um operador não lê os dados dos clientes.** Ele vê nomes e saldos, mas **não** as conversas, arquivos, memória, contas ou contatos de um espaço. Para ajudar um cliente, ele precisa ser **convidado como membro**, o que fica registrado e o cliente pode revogar.

## Quem pode criar conta

Em **Acesso**, você controla o cadastro:

- **Quem pode criar conta:** uma lista de **e-mails** e de **@domínios** inteiros. Só quem está na lista cria conta. Os outros recebem *"O cadastro está fechado"*.
- **Lista de espera:** quem tentou entrar sem estar na lista aparece aqui, com **Aprovar** e **Dispensar**.

Adicione o domínio de um cliente à lista quando fechar um contrato, e o administrador do cliente convida a equipe dele.

## Empresas

Em **Empresas** você cria o ambiente de cada cliente:

1. **Criar empresa:** informe o **Nome da empresa** e o **E-mail do administrador**, e (se quiser) um limite de **Assentos**.
2. O Althius envia um **convite** ao administrador. Ele entra e convida o time.
3. Acompanhe **membros**, **assentos** e **convites pendentes** de cada empresa, com **Reenviar** e **Copiar** o link.
4. **Excluir** apaga o workspace, os bots, os arquivos e as contas que existem só nele. É **definitivo**: o app pede para digitar o nome da empresa.

O botão **Enviar e-mail de teste** confirma se os e-mails estão saindo. Se não, o painel avisa *"Os convites não estão saindo por e-mail"*, e você pode compartilhar o link à mão.

## Créditos e limite de dados

Em **Créditos**, para cada organização:

- veja os **créditos mensais** e as **recargas**;
- **Adicionar** créditos, **Definir mensal** (a franquia) ou **Usar padrão**;
- defina o **limite de dados por cliente, em reais** (**Definir limite**). Quando o cliente o atinge, as consultas de inteligência param até o mês seguinte.
- um **valor de US$ 1 em reais** para a conversão de custos.

## Inteligência e fontes de dados

Em **Inteligência** (`/admin/intelligence`) ficam as chaves dos **serviços de dados** que o Althius usa para enriquecer, achar empresas e vigiar sinais. Cada serviço mostra se está **Ativo** ou **Não configurada**, o uso **neste mês** e permite **Trocar** ou **Remover** a chave. Os clientes **nunca** veem o nome dos fornecedores: veem só a ação (por exemplo, *"buscando dados"*).

## Plugins

Em **Envios de plugins** (`/admin/plugins`), você revisa os plugins que as pessoas enviaram: **Aprovar** ou **Rejeitar** com um **Motivo**. O app testa o plugin antes.

## Dicas

- **Teste a entrada** com um segundo e-mail antes de fechar o cadastro, para não se trancar para fora.
- Mantenha o seu e-mail na lista de administradores e **verificado**.
- Revise o **limite mensal** de cada cliente depois do primeiro mês de uso.
