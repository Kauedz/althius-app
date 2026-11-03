# Althius: mensageria própria sobre Matrix (ao lado da Unipile)

> Decisões do Kauê (2026-11-03): trocar a Unipile por pontes `mautrix` sobre um servidor Matrix próprio; rodar tudo neste PC por enquanto; e-mail pelo conector do Composio; cada conexão pede um aviso de ciência de risco (bloqueios por conta e risco do usuário).

**Meta:** o usuário conecta WhatsApp (depois LinkedIn e Instagram) pelo Althius, as sequências enviam por essas contas e as respostas chegam de volta, sem fornecedor hospedado.

**Arquitetura:** servidor Matrix (Synapse + Postgres) e uma ponte `mautrix` por rede, em Docker. O Althius fala com a ponte pela API de provisionamento (login, QR, identificar contato) e com o Matrix pela API de cliente (enviar e ler respostas, via `/sync`). Tudo atrás de uma interface neutra (`SequenceSender` já existe; entra um leitor de respostas), carregado só quando configurado.

## Tarefas

1. **Infra local** — `infra/matrix/`: compose com Synapse, Postgres e a ponte do WhatsApp; geração de configuração e segredos fora do git. Pronto quando: a ponte sobe e o login por QR devolve um código pela API de provisionamento.
2. **Contrato e adaptador** — porta `MessagingBridge` (iniciar login, estado, enviar, ouvir respostas) e adaptador Matrix com servidor falso para testes offline. Mesmos testes de conformidade para qualquer provedor.
3. **Login com aviso de risco** — a tela de contas remetentes mostra o QR, depois do aviso de ciência; a aceitação fica registrada (quem, quando, qual canal) e vale por conexão.
4. **Envio** — o despachante envia WhatsApp pela ponte, respeitando os limites já existentes (janela, teto diário, intervalo).
5. **Respostas** — o leitor de `/sync` registra a resposta na conta e pausa a sequência (regra que já existe).
6. **E-mail pelo Composio** — o passo de e-mail envia por um conector Gmail ou Outlook do Composio, no lugar da Unipile.
7. **LinkedIn e Instagram** — pontes `mautrix-linkedin` e `mautrix-meta`, no mesmo molde.
8. **Unipile continua como provedor opcional** — decisão do Kauê: o código da Unipile fica, para uso futuro. O despachante prefere a ponte quando a pessoa conectou por ela e cai na Unipile quando configurada. Nada é removido.

## Aviso de ciência (rascunho, para aprovar)

> Conectar sua conta usa um acesso não oficial. WhatsApp, LinkedIn e Instagram podem limitar ou bloquear contas que enviam mensagens automáticas ou em volume. Você usa por sua conta e risco, e o Althius não se responsabiliza por bloqueios.
> [Cancelar] [Entendi e quero conectar]

## Riscos conhecidos

- As pontes são AGPL-3.0: rodar sem modificar e separadas do app; se modificarmos, publicamos a modificação.
- A memória livre deste PC é pequena (cerca de 1 GB); Docker, Synapse e a ponte pedem mais. Pode ficar lento.
- Protocolos não oficiais mudam: a ponte precisa de atualização frequente.
