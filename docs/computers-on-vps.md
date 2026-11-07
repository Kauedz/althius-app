# Computers on a VPS

How to run Althius on your own VPS so every person in every space gets an isolated, persistent
Linux computer: a desktop, a browser that keeps its sign-ins, a terminal and files. This is the
production setup. Desktop mode (`SANDBOX_PROVIDER=desktop`, the bot uses the home folder of the
machine it runs on) is for local development only.

Related: [Docker computers](./self-host-docker-computers.md) (limits, egress, mounts),
[Production deployment](./self-host-production.md), [The bot's computer](./computer.md).

## What each customer gets

| Concept | One per | Contains |
| --- | --- | --- |
| **Team Computer** (default) | person, per space (`team:<spaceId>:<userId>`) | one container, one persistent home, shared by that person's bots |
| **Screen** | bot, on a Team Computer | its own desktop and browser profile; sign-ins carry over between that person's bots |
| **Private computer** | bot (`bot:<botId>`), opt-in in the bot's Advanced settings | its own container and home |

Two people in the same space never share a computer, files or browser sign-ins. Spaces never share
anything. Containers run as UID 1000 with every capability dropped, `no-new-privileges`, and on
their own network.

## Lifecycle

| Event | What happens | Setting |
| --- | --- | --- |
| A bot needs the computer | Container is created, or resumed if it exists (cold start a few seconds; first boot after an image update longer) | — |
| No activity | Computer stops; home, browser profile and files stay on disk | `SANDBOX_IDLE_MS` (default `600000`, 10 min; `0` never sleeps) |
| **Stop computer** | Shut down now; starts again when needed | computer menu |
| **Update computer** | Save the workspace and recreate on the current image | computer menu |
| **Reset computer** | Go back to the last saved workspace; unsaved work is lost | computer menu |
| **Recover computer** | Recreate a computer that is broken, keeping the home | computer menu |
| Settings change (limits, DNS, mounts, disk quota) | Applied on the next start; incompatible containers are replaced, homes kept | — |

Users see the active mode in **Settings → Computer**: *Cloud computer* (this setup), *This
computer* (desktop mode, local development) or *No computer*.

## Setup

1. Provision an Ubuntu 24.04 VPS (see sizing below), harden it as in
   [Production deployment](./self-host-production.md), and install Docker Engine 26 or newer
   (bot homes use volume subpaths, API 1.45+). Docker Desktop and rootless Docker are not supported
   for production.
2. Copy `infra/compose/vps.env.example` into the stack's `.env` and fill in the secrets. The
   computer-specific lines are:

   ```env
   SANDBOX_PROVIDER=docker
   SANDBOX_SUPERVISOR_TOKEN=   # openssl rand -hex 32
   SCREEN_PROXY_SECRET=        # openssl rand -hex 32, different from the one above
   SANDBOX_COMPUTER_EGRESS=restricted
   ALTHIUS_COMPUTER_MEMORY=2g
   ALTHIUS_COMPUTER_CPUS=2
   ALTHIUS_COMPUTER_PIDS_LIMIT=2048
   ALTHIUS_COMPUTER_DISK=       # e.g. 10g, only on XFS with pquota (see Disk)
   SANDBOX_MAX_COMPUTERS_PER_USER=3
   SANDBOX_MAX_COMPUTERS_PER_SPACE=20
   SANDBOX_TEAM_SCREEN_LIMIT=4
   SANDBOX_IDLE_MS=600000
   ```

3. Install the egress rules once, so computers reach the internet but not the host, the private
   network or the cloud metadata endpoint:

   ```bash
   sudo bash infra/compose/restrict-computer-egress.sh
   ```

4. Start the stack with the Docker overlay. It builds the computer image, adds the supervisor on
   the internal network (never published) and makes `docker` the computer default:

   ```bash
   docker compose --env-file .env \
     -f infra/compose/docker-compose.prod.yml \
     -f infra/compose/docker-compose.prod.docker.yml \
     up -d --build --wait --pull never
   ```

5. Check it: sign in, open a bot, choose **Agent computer**. Settings → Computer should say
   *Cloud computer · Active*.

## Sizing

Each computer runs Xvfb, a window manager and Chromium. Measured ceilings are the defaults above
(2 GB, 2 CPUs); a typical active computer uses about 1–1.5 GB and short CPU bursts. Asleep, it uses
only disk. Plan RAM for the computers that are **active at the same time**, not for every account.

| Item | Per unit |
| --- | --- |
| Base stack (Postgres, API, worker, web, Caddy, messaging bridges) | ~4 GB RAM, 2 vCPU |
| Active computer | 1.5–2 GB RAM, 0.5–1 vCPU average |
| Home folder (files, browser profile, caches) | 1–5 GB disk per person |
| Computer image | ~3 GB disk, once |

Rule of thumb for a B2B prospecting workload, one person per customer, about a third of customers
active at peak with a 10-minute idle sleep:

| VPS (Hetzner, Nov 2026, excl. VAT) | Active computers | Customers | Cost per customer |
| --- | --- | --- | --- |
| CPX42 — 8 vCPU shared, 16 GB, €69.49/mo | ~6 | ~15–20 | ~€3.5–4.5 (≈ R$22–28) |
| CPX52 — 12 vCPU shared, 24 GB, €100.49/mo | ~10 | ~25–30 | ~€3.5–4 (≈ R$20–25) |
| CCX33 — 8 vCPU dedicated, 32 GB, €138.49/mo | ~14 | ~35–45 | ~€3–4 (≈ R$19–25) |

These are estimates; measure with `docker stats` under real use and adjust
`SANDBOX_MAX_COMPUTERS_PER_SPACE` and the instance size. Shared vCPU plans are fine to start;
move to dedicated vCPUs when browser work feels slow at peak. Docker computers do not bill while
running, so the uptime cap for hosted providers (`COMPUTER_MAX_ACTIVE_MS`) does not apply; only
idle sleep frees their memory.

## Disk

Two separate things can fill the disk:

- **The computer's own filesystem** (apt installs, `/tmp`): cap it with `ALTHIUS_COMPUTER_DISK`.
  Docker enforces this only when `/var/lib/docker` is overlay2 on XFS mounted with `pquota`:

  ```bash
  # on a fresh data volume, before installing Docker
  sudo mkfs.xfs /dev/sdb
  echo '/dev/sdb /var/lib/docker xfs defaults,pquota 0 0' | sudo tee -a /etc/fstab
  sudo mount -a
  ```

- **Home folders** (under `DATA_DIR`, in the `appdata` volume): put that volume on XFS with
  `prjquota` and give each `homes/<id>` directory a project quota with `xfs_quota`, or move homes to
  object storage (`OBJECT_STORAGE_BUCKET`, see [Storage](./self-host-storage.md)). Monitor free
  space on the host either way.

## Security checklist

- [ ] `SANDBOX_SUPERVISOR_TOKEN` and `SCREEN_PROXY_SECRET` set, 32+ characters, different from
      each other and from `BETTER_AUTH_SECRET`.
- [ ] Supervisor not published on any host port (the overlay keeps it on the internal network).
- [ ] `SANDBOX_COMPUTER_EGRESS=restricted` and the ruleset installed; the supervisor refuses to
      start computers if the rules are missing.
- [ ] Per-computer ceilings set (memory, CPUs, PIDs) and caps per user and space.
- [ ] No `SANDBOX_COMPUTER_MOUNTS` unless every space may see the mounted folder.
- [ ] Never `SANDBOX_PROVIDER=desktop` on a shared server: it gives every bot the server's own
      home folder.

## Do not use on a VPS

- Desktop mode (`SANDBOX_PROVIDER=desktop`): no isolation between people.
- `SANDBOX_COMPUTER_EGRESS=open` unless computers must reach a private service; it exposes the
  host and cloud metadata to anything a bot runs.
- Docker Desktop or rootless Docker: the egress rules cannot be enforced.
