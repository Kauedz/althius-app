# Receita CNPJ refresh timer

The official Receita Federal CNPJ open data dump is **monthly**. The worker already
checks every 6 hours for a newer month (and now also for a mid-month republish of
the current month, via WebDAV last-modified). This systemd timer is the daily
guarantee that the check still runs if the worker process was down.

There is no official national daily dump. `nova-empresa-aberta` (opened in the last
2 days) stays empty until a newer official file is imported, unless
`ALTHIUS_CNPJ_DAILY_URL` points at a JSON list of newly opened CNPJs.

## Install on the VPS

```bash
install -m 644 infra/systemd/althius-cnpj-refresh.service /etc/systemd/system/
install -m 644 infra/systemd/althius-cnpj-refresh.timer /etc/systemd/system/
install -m 644 infra/systemd/althius-enrichment-queue.service /etc/systemd/system/
install -m 644 infra/systemd/althius-enrichment-queue.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now althius-cnpj-refresh.timer
systemctl enable --now althius-enrichment-queue.timer
systemctl list-timers althius-cnpj-refresh.timer
```

Manual run:

```bash
docker exec althius-prod-api node apps/api/dist/cli/refresh-cnpj-base.js
```
