# ADR: Aquecimento do computador (Prewarm v2) sem pool genérico

Status: Aceito (`COMPUTER_PREWARM_V2_ENABLED`, desligado por padrão)

## Contexto

Cada computador do Althius possui um caminho de armazenamento persistente vinculado na criação do contêiner ou sandbox (home do workspace do espaço/bot e layout `team` vs `dedicated`). Diferente de um worker stateless HTTP, um contêiner já iniciado não pode trocar o subcaminho de volume montado em tempo de execução para servir outro bot ou outro espaço.

Ao mesmo tempo, computadores ociosos dormem após `SANDBOX_IDLE_MS` (padrão de 10 minutos, 600.000 ms), causando um cold start de alguns segundos na próxima interação.

## Decisão

1. **Sem pool genérico pré-aquecido:** Não mantemos um pool global de sandboxes anônimos compartilhados entre bots/espaços. Um pool genérico exigiria remontar volumes/homes em runtime (impossível sem suporte privilegiado/FUSE no host) e criaria risco de isolamento entre tenants.
2. **Prewarm direcionado por bot (`ASSISTANT_PREWARM_COMPUTER` + `COMPUTER_PREWARM_V2_ENABLED`):**
   - Mantém os gatilhos da S4 (`message` e `routine`) e adiciona os gatilhos da UI (`panel` ao abrir o painel do computador e `composer` ao focar o compositor).
   - Aplica limite por bot de **1 aquecimento a cada 2 minutos** (`PREWARM_COOLDOWN_MS = 120_000`) em todas as origens (`panel | composer | routine | message`).
   - Aplica semáforo global de concorrência (`COMPUTER_PREWARM_MAX_CONCURRENT`, padrão `2`) para proteger a RAM do host durante picos.
   - Usa heurística do último uso (`lastRunUsedGraphicalTools`): só aquece a pilha gráfica (`connectScreen` / display + navegador) se a última execução do bot usou ferramentas gráficas (`computer_*`, `browser_*`).
   - Falhas no aquecimento são apenas registradas em log (`computer.warm_failed`) e nunca derrubam a resposta nem a execução principal.

## Ajuste de `SANDBOX_IDLE_MS` (trade-off RAM × cold start)

- **Manter padrão (600.000 ms / 10 min):** menor consumo de RAM em VPS com muitos bots; prewarm v2 esconde o cold start quando o operador abre o painel ou foca o compositor.
- **Aumentar para 20–30 min (`1_200_000`–`1_800_000`)** em hosts com folga de memória reduz ainda mais suspensões entre turnos, ao custo proporcional de RAM mantida por sandbox ativo. O padrão do repositório permanece inalterado.
