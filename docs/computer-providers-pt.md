# Provedores de Computador, Custos Estimados e Passo a Passo E2B (pt-BR)

Este guia descreve como funciona a medição de uso/custo de computadores remotos (`COMPUTER_COST_METERING_ENABLED`) e o procedimento seguro para testar **E2B Hobby** e planejar a migração futura para **Boat**, mantendo **Docker** como padrão na VPS.

---

## 1. Resumo de custos por provedor (fórmula e estimativas)

| Provedor | Modelo de cobrança | Referência por hora | Observação |
| --- | --- | --- | --- |
| **Docker (VPS)** | Sem custo adicional por hora | US$ 0 (ou custo amortizado opcional da VPS) | Padrão do Althius |
| **E2B (template `althius-computer`, 2 vCPU, 4 GiB)** | Por segundo ativo (`vCPU × taxa + GiB × taxa`) | **~US$ 0,1656/h** | Recomendado construir o template antes |
| **E2B (desktop padrão, 8 vCPU, 8 GiB)** | Por segundo ativo | **~US$ 0,533/h** (~3× mais caro) | Fallback se `althius-computer` não existir |
| **Boat (`default`, 4 vCPU, 8 GB)** | Plano mensal + excedente na carteira | **US$ 0,036/h** | Plano US$ 20/mês (~555 h incluídas) |

> **Importante:** Todos os valores em dólar exibidos no app são **estimativas configuradas por ambiente** (`COMPUTER_RATES_JSON`), **nunca** a fatura real nem o saldo oficial da conta no provedor. Se uma taxa não estiver definida para o `kind` do provedor, o Althius mostra apenas as horas sem inventar valor em dólar.

---

## 2. Variáveis de ambiente da medição (`.env`)

Todas as flags começam desligadas por padrão. **Nunca** versione chaves reais nem cole valores em arquivos do Git.

- `COMPUTER_COST_METERING_ENABLED=false` — ativa o cálculo e o cartão de uso no Admin.
- `COMPUTER_RATES_JSON` — taxas opcionais em JSON por provedor (ex.: `{"docker":{"usdPerHour":0},"e2b":{"usdPerVcpuSecond":0.000014,"usdPerGibSecond":0.0000045,"vcpu":2,"gib":4},"boat":{"default":{"usdPerHour":0.036}}}`).
- `E2B_CREDIT_BUDGET_USD` — orçamento estimado para exibir barra de consumo e emitir alerta diário `computer.credit_low` quando restar menos de `COMPUTER_CREDIT_ALERT_PERCENT`% (padrão `20`).
- `COMPUTER_SPACE_HOURS_CAP_MONTH=0` e `COMPUTER_SPACE_COST_CAP_USD_MONTH=0` — teto mensal (mês UTC) por espaço; recusa **novos** inícios/retomadas sem interromper execuções em andamento.
- `E2B_SESSION_LIMIT_MS` — teto contínuo do plano (ex.: `3600000` para 1 h no E2B Hobby); o adaptador pausa e retoma entre comandos antes do limite para zerar o contador preservando os arquivos do workspace.

---

## 3. Passo a passo do Renan — E2B (opcional, teste)

> **Regra de segurança:** nunca envie sua chave de API para chats, logs, commits ou arquivos do repositório. O Docker continua sendo o padrão; nunca rode este procedimento durante uma reimportação da Receita ou deploy em andamento.

1. **Criar a conta:** acesse https://console.e2b.dev/sign-up. O plano **Hobby** dá US$ 100 de crédito único sem cartão e limita sessões contínuas em **1 hora**. No Console, abra **Limits** e configure um limite de gasto baixo.
2. **Gerar a API key:** em **API Keys** no Console, gere a chave (`e2b_...`) e salve apenas no seu gerenciador de senhas.
3. **Construir o template pequeno (`althius-computer`, recomendado):** no seu computador, em um terminal PowerShell na raiz do repositório (sem gravar a chave em disco):
   ```powershell
   $env:E2B_API_KEY = Read-Host "E2B API key"
   pnpm sandbox:e2b-template
   ```
   Feche o terminal ao concluir. Isso evita cair no desktop padrão de 8 vCPU/8 GiB (~3× mais caro). Reconstrua apenas se `packages/adapters/src/e2b-template.ts` mudar.
4. **Editar `/srv/althius/.env` na VPS (ordem obrigatória):**
   - Defina **`E2B_API_KEY` primeiro**: se `SANDBOX_PROVIDER=e2b` subir sem a chave, o Althius desativa os computadores (`none`).
   - Defina `SANDBOX_PROVIDER=e2b`.
   - Recomendado no plano Hobby: mantenha `SANDBOX_IDLE_MS=600000` (10 min) e defina `COMPUTER_MAX_ACTIVE_MS=3300000` (55 min, abaixo do limite contínuo de 1 h).
   - Opcionais de medição/renovação: `COMPUTER_COST_METERING_ENABLED=true`, `COMPUTER_RATES_JSON`, `E2B_CREDIT_BUDGET_USD`, `E2B_SESSION_LIMIT_MS=3600000`.
5. **Aplicar via script de deploy fora do horário de pico:**
   ```bash
   ./scripts/deploy-vps.sh
   ```
6. **Verificar saúde:**
   ```bash
   curl -fsS http://127.0.0.1:3100/internal/health
   ```
   Confirme o campo `"sandbox": "e2b"`, abra o computador de um bot no app, execute uma tarefa curta e confira o consumo em **Usage** no Console da E2B.
7. **Voltar para Docker:** troque `SANDBOX_PROVIDER=docker` no `.env`, rode novamente `./scripts/deploy-vps.sh` e confirme `"sandbox": "docker"` em `/internal/health`.
8. **Trocar de conta E2B ou migrar para Boat:**
   - Para trocar de conta E2B, atualize apenas `E2B_API_KEY` e reinicie com o script de deploy.
   - Para **Boat** (destino de produção após o teste), preencha `BOAT_API_KEY`, troque `SANDBOX_PROVIDER=boat` e ajuste `COMPUTER_RATES_JSON` com a taxa do seu plano.
