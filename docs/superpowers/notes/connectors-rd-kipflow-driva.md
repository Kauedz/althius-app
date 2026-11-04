# RD Station CRM, Kipflow e Driva

Pesquisa feita em 4 de novembro de 2026. Nada aqui foi chamado de verdade: não há credenciais e não há como testar.

## RD Station CRM (v2): dá para fazer, falta uma coisa sua

Segundo a [documentação oficial de autenticação](https://developers.rdstation.com/es/reference/crm-v2-authentication):

- A autenticação é OAuth 2.0. Quem registra o app na App Store da RD (uma vez, por produto) recebe `client_id` e `client_secret`. Cada produto RD tem as suas próprias credenciais.
- O cliente final só **entra na própria conta e autoriza**, igual aos conectores atuais. Ele não cola chave nenhuma.
- O fluxo: gerar o código de autorização, trocar por tokens ([passo 3](https://developers.rdstation.com/reference/crm-v2-authentication-step3)) e renovar. O código vale 5 minutos e só pode ser usado uma vez. O `access_token` vale 2 horas. A cada renovação a RD devolve um **novo** `refresh_token`, e o anterior deve ser descartado. Por isso a renovação precisa ser gravada de forma atômica, senão duas instâncias derrubam a conexão uma da outra.
- Recursos úteis para a Althius (v2): contatos, organizações e negociações (listar, criar, obter e atualizar), mais funis, etapas, tarefas e usuários (somente leitura). A visibilidade do usuário dono do token no CRM limita o que a API enxerga.

O desenho que eu faria: um adaptador de CRM atrás de uma interface neutra (exportar conta e contatos, criar negociação, ler etapas), com a conexão por OAuth guardada cifrada por workspace e a renovação com trava no Postgres. Os testes ficam offline, com respostas gravadas inventadas.

**O que eu preciso de você para começar:** registrar o app na App Store da RD e me dizer onde colocar o `client_id` e o `client_secret` (a mesma tela de admin da chave de enriquecimento serve). Sem isso não há o que autorizar.

## Kipflow: não encontrei

A busca não achou nenhum produto com esse nome. O mais parecido é a [Kissflow](https://docs.kissflow.com/article/eti08yofnz-get-started-api) (fluxos de trabalho, API REST com chave por usuário no cabeçalho), que não parece ser o que você quer para vendas. Preciso do **endereço do site ou da documentação**, ou de uma frase sobre o que a ferramenta faz.

## Driva: não encontrei documentação pública

A busca não retornou nada sobre a Driva.io nem sobre uma API dela. Se ela só oferece acesso sob contrato, preciso da **documentação que você recebeu** (ou um contato para pedir). Enquanto isso, o enriquecimento de empresas brasileiras já tem duas fontes públicas de CNPJ (BrasilAPI e ReceitaWS) e a busca interna de pessoas e empresas.

## Resumo

| Conector | Estado | Falta |
| --- | --- | --- |
| RD Station CRM | viável, desenho pronto | você registrar o app na RD e passar as credenciais |
| Kipflow | não identificado | endereço ou documentação |
| Driva | sem documentação pública | documentação do contrato |
