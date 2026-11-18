# Latência e benchmark de computadores

Este guia explica como ativar as medições de latência por etapa (`COMPUTER_TIMING_ENABLED`) e executar o benchmark comparativo entre Docker local, provedor falso offline e provedores remotos (Boat / E2B).

## 1. Telemetria em execução (`COMPUTER_TIMING_ENABLED`)

Quando `COMPUTER_TIMING_ENABLED=true`, o adaptador registra eventos estruturados `computer.step_ms` no log de aplicação com:

- `step`: `cold_start`, `ensure`, `run`, `observe` ou `act_total`
- `durationMs` / `computer.step_ms`: tempo gasto na etapa em milissegundos
- `provider` e `computer.id`: provedor e identificador do computador
- `computer.frame_bytes` e `computer.frame_mime`: tamanho e tipo da imagem capturada
- `computer.actions_per_call` e `computer.roundtrips_per_step`: ações por chamada e idas/voltas de rede

Com `COMPUTER_TIMING_ENABLED=false` (padrão), nenhum temporizador ou registro extra é executado.

## 2. Como rodar o benchmark (`scripts/computer-bench.ts`)

Cada execução roda `N` ciclos (padrão `20`, máximo `200`) de `observe -> act (3 ações) -> observe` com teto de tempo (padrão 10 minutos) e salva o relatório JSON sanitizado em `.scratch/openmausbot/bench-<provedor>-<data>.json` (ignorado pelo Git).

### Offline / Docker local

```powershell
# Teste offline rápido com provedor fake
pnpm exec tsx scripts/computer-bench.ts --provider fake --cycles 5

# Benchmark contra o supervisor Docker local (20 ciclos)
pnpm exec tsx scripts/computer-bench.ts --provider docker --cycles 20
```

### Comparativo A/B com provedores remotos (custo real)

Provedores pagos exigem `--confirm-cost` e a respectiva chave definida apenas na sessão do terminal (nunca em arquivo versionado):

```powershell
# E2B (opcional)
$env:E2B_API_KEY = Read-Host "E2B_API_KEY"
pnpm exec tsx scripts/computer-bench.ts --provider e2b --confirm-cost --cycles 20

# Boat (custo de referência: default US$ 0,036/h cobrado por segundo no plano pago)
$env:BOAT_API_KEY = Read-Host "BOAT_API_KEY"
pnpm exec tsx scripts/computer-bench.ts --provider boat --confirm-cost --cycles 20
```

## 3. Como interpretar os números

- **`cold_start` (p50/p95):** tempo para provisionar ou acordar a máquina antes do primeiro turno; orienta se vale usar aquecimento (`F12`).
- **`observe` e `avgFrameBytes`:** tempo de captura e peso do quadro PNG atual; decide se a compressão JPEG (`F2`) traz ganho líquido.
- **`act_total` e `roundtripsPerStep`:** em provedores remotos (`LinuxDesktop`), hoje ocorre `ensure` + N comandos + `observe`; comparar com `Docker` (`/actions` em lote) mostra o potencial da fusão de comandos (`F3`).
