<p align="center"><img src="assets/logo-wordmark.png" alt="windcone" width="640"></p>

# windcone

Self-hosted global AI weather forecasts on your own GPU. One compose file, one
button, real ECMWF initial conditions.

## What you get

- **A global 0.25° forecast** from Microsoft Aurora 1.5, initialised with real
  ECMWF IFS open data — no API key.
- **Five layers** — temperature, wind, clouds, precipitation and pressure — rendered
  as map tiles, with units you can switch in the header.
- **Labelled isobars** and `L`/`H` markers at cyclone and anticyclone centres.
- **Animated wind particles** that follow the real u/v field.
- **A point panel**: click anywhere, see every variable for every step.
- **One `docker compose`**, two images, no `make`, no cloud account.

## Screenshots

Real output from a run initialised with ECMWF IFS data (29 November 2026, 00 UTC).

**Temperature** — the field sits on a muted OpenStreetMap basemap for orientation.

![Temperature layer](docs/screenshots/01-temperature.jpg)

**Wind** — the «ветер» toggle adds animated particles that follow the flow.

![Wind particles](docs/screenshots/02-wind-particles.jpg)

**Pressure** — every isobar carries its value, `L` marks a cyclone centre and `H`
an anticyclone.

![Pressure layer](docs/screenshots/03-pressure.jpg)

---

# Quick start

Two paths, both work end to end: **Docker** (nothing to install) or a **local
virtual environment** (faster to hack on). Needs an NVIDIA GPU with 16 GB and
about 15 GB of free disk.

## Linux

### Docker

```bash
git clone https://github.com/smirnovegorv/windcone.git && cd windcone
./scripts/docker-up.sh
docker compose run --rm app windcone init --model aurora-1.5-6h
docker compose up -d
```

Open <http://localhost:8080>.

### Local

```bash
git clone https://github.com/smirnovegorv/windcone.git && cd windcone
./scripts/setup.sh
./scripts/check.sh
source .venv/bin/activate
windcone init --model aurora-1.5-6h
windcone run  --model aurora-1.5-6h --days 1 --source ifs
windcone serve
```

Open <http://localhost:8000>.

## Windows (WSL2)

Everything runs inside WSL: Windows provides the GPU driver, Docker Desktop and
the browser. Open a WSL terminal (`wsl` in PowerShell) and follow the Linux
commands. Prerequisites:

- Windows 11 and a recent NVIDIA driver;
- WSL2 with Ubuntu (`wsl --install -d Ubuntu`);
- Docker Desktop, running, for the Docker path.

Check the GPU is visible before starting:

```bash
nvidia-smi
docker run --rm --gpus all nvidia/cuda:12.8.1-base-ubuntu24.04 nvidia-smi
```

### Docker

```bash
cd ~
git clone https://github.com/smirnovegorv/windcone.git && cd windcone
./scripts/docker-up.sh
docker compose run --rm app windcone init --model aurora-1.5-6h
docker compose up -d
```

Open <http://localhost:8080>.

### Local

```bash
cd ~
git clone https://github.com/smirnovegorv/windcone.git && cd windcone
./scripts/setup.sh
./scripts/check.sh
source .venv/bin/activate
windcone init --model aurora-1.5-6h
windcone run  --model aurora-1.5-6h --days 1 --source ifs
windcone serve
```

Open <http://localhost:8000>.

### Windows specifics

| Thing | Why | What to do |
|---|---|---|
| Keep the repository in `~`, not `/mnt/c` | `C:` is much slower for thousands of small files (venv, pip) | clone into the WSL home, as above |
| Keep data in `~` too | NetCDF runs are hundreds of MB | `export WINDCONE_DATA=~/wc/data` |
| `/tmp` is wiped on WSL restart | weights and runs disappear | never keep them in `/tmp` |
| `localhost` does not open | rare WSL2 port forwarding glitch | `hostname -I` → `http://<ip>:8000` |
| `nvidia-smi` missing in WSL | old Windows driver | update the NVIDIA driver; no Linux driver needed |
| Docker sees no GPU | Docker Desktop not running or outdated | start Docker Desktop and update it |
| CRLF line endings | git on Windows converts them | already handled by `.gitattributes` |

Native Windows Python is not supported: Earth2Studio and Aurora target Linux.

## Where does the `windcone` command come from?

There is no `windcone` file in the repository. `pip install` generates it inside
the virtual environment from the entry point declared in `pyproject.toml`:

```toml
[project.scripts]
windcone = "windcone.__main__:main"
```

After `setup.sh` the executable lives at `.venv/bin/windcone`. Either activate the
environment or call it by path:

```bash
source .venv/bin/activate
windcone models          # → persistence, aurora-1.5-6h

# or without activation
./.venv/bin/windcone models
```

## How long it takes

| Step | Time |
|---|---|
| `./scripts/docker-up.sh` (first build) | 10–20 min |
| `windcone init` (4.8 GB) | 3–10 min |
| `windcone run --days 1 --source ifs` | ~13 min on a 16 GB card |
| `windcone serve` | instant |

If the ECMWF mirror answers `503`, switch it:

```bash
export WINDCONE_IFS_MIRROR=google   # aws | google | azure | ecmwf
```

---

# What to check

| Step | Expected |
|---|---|
| `./scripts/check.sh` | `24 passed`, then `проверка пройдена` |
| `windcone models` | two engines, weight status in the middle column |
| `windcone run --model persistence --days 1` | a `.nc` file, 4 steps |
| `curl localhost:8000/health` | `{"status":"ok","gpu":{...}}` |
| `curl localhost:8000/v1/runs` | list with your run |
| `.../v1/runs/<id>/point?lat=59.85&lon=30.14` | nearest grid point and a series |
| `.../v1/runs/<id>/tiles/t2m/0/2/2/1.png` | a PNG tile |
| Browser | map, five layer chips, labelled pressure, wind toggle, slider, point panel |

## If something fails

| Symptom | Cause | Fix |
|---|---|---|
| `ModelNotReady` | weights are not downloaded | `windcone init --model aurora-1.5-6h` |
| `SourceNotReady` | source not wired | use `--source ifs` or `synthetic` |
| `503` from ECMWF | mirror overloaded | `export WINDCONE_IFS_MIRROR=google` |
| Map is grey or empty | WebGL disabled in the browser | enable hardware acceleration |
| Map is one colour | `persistence`/`synthetic` gives a constant field | run Aurora on IFS |
| `docker compose` sees no GPU | no NVIDIA container toolkit | check `nvidia-smi` inside the container |
| Tests fail on import | environment not activated | `source .venv/bin/activate` |

---

# CLI

| Command | What it does |
|---|---|
| `windcone models` | list engines and whether their weights are present |
| `windcone init --model ...` | download and verify weights |
| `windcone run --model ... --days N` | run one forecast into `data/runs/` |
| `windcone serve` | start the HTTP API (and the web page) |
| `windcone runs` | list stored runs |

`init` flags: `--dry-run` (show the plan), `--verify` (checksums only), `--force`
(re-download).

# API

| Endpoint | Purpose |
|---|---|
| `GET /health` | status and GPU |
| `GET /v1/models` | available engines |
| `POST /v1/jobs` | `{model_id, days, source}` → job |
| `GET /v1/jobs/{id}` | state, stage, progress |
| `GET /v1/runs` | stored runs |
| `GET /v1/runs/{id}/layers` | layers and time steps |
| `GET /v1/runs/{id}/legend/{layer}` | colour scale for a layer and unit |
| `GET /v1/runs/{id}/tiles/{layer}/{step}/{z}/{x}/{y}.png` | map tile |
| `GET /v1/runs/{id}/windfield/{step}.png` | packed u/v field for the wind animation |
| `GET /v1/runs/{id}/point?lat&lon` | series at a point |
| `GET /v1/runs/{id}/artifact` | NetCDF download |

# Map

Layers: temperature (`t2m`), wind (`u10m`/`v10m`), clouds (`tcc`), precipitation
(`tp1h`), pressure isobars (`msl`). The pressure layer draws contour labels and
marks cyclone and anticyclone centres. A point qualifies as `L`/`H` when it is a
local minimum/maximum of the mean sea level pressure inside a roughly 10-degree
neighbourhood and differs from that neighbourhood by at least 5 hPa (lows) or
3 hPa (highs) — enough for a closed isobar to enclose it. Highs get the gentler
threshold because broad anticyclones have weaker gradients. Units: °C/°F, м/с, км/ч, миль/ч, узлы, мм/ч,
дюйм/ч, гПа, мм рт. ст., дюйм рт. ст.

Tiles are 256×256 PNGs rendered per zoom level from the 0.25° field and cached on
disk, so zooming does not stretch one big image. A click opens the point panel;
«Все данные» shows all 90 variables for every step.

The time slider shows the calendar date and the UTC hour, with a clickable tick per
model step and a hint that the model only produces fixed six-hour steps
(шаг модели 6 ч) — you cannot pick an arbitrary hour.

The URL carries the view, so a link can point at a specific picture:
`?layer=msl&step=2&lat=59&lon=-25&zoom=4&wind=1`.

The «ветер» toggle overlays animated wind particles. The server packs the global
u/v field into an RGBA texture (/v1/runs/{id}/windfield/{step}.png: R = u, G = v),
decoded in the browser into a float grid. A canvas layer above the map moves a few
thousand particles through that field; each leaves a short trail that fades out, so
the flow reads like moving air rather than arrows. Particles live in Web Mercator
coordinates, so they stay anchored while the map is panned, and the loop stops when
the tab is hidden.

# Downloading weights

`windcone init --model aurora-1.5-6h` reads file sizes and SHA-256 from the
Hugging Face API for a pinned revision, downloads into `<file>.part` so an
interrupted run resumes, verifies every checksum and refuses to start when disk
space is short.

```
windcone init — aurora-1.5-6h
  модель     Aurora 1.5, 0.25 deg, 6-hourly (Microsoft Research).
  источник   microsoft/aurora @ c1712147
  папка      ~/wc/weights/aurora

• всего 4,8 ГБ в 2 файлах
✓ aurora-0.25-v1.5.ckpt  4,7 ГБ  уже скачан
• aurora-0.25-v1.5-static.pickle  142,6 МБ
  ████████████░░░░░░░░░░░░░░  47.1%  67,2 МБ / 142,6 МБ  6,3 МБ/с  осталось 0:12
✓ aurora-0.25-v1.5-static.pickle — сумма совпала
```

# Verified against an independent run

A 24 h global Aurora forecast initialised from 2026-11-24 06 UTC matches our own
standalone pipeline to **RMSE 0.023 K** (max difference 0.25 K).

Sea-ice concentration (`sic`) is not part of ECMWF open data; it is filled with
zeros and recorded in `meta.json` as `"substituted": "sic"`.

# What it is not

Windcone does not replace official forecasts. It is an experiment: a global AI
forecast running on a consumer GPU.

# License

MIT. Model weights are distributed by their authors under their own terms —
see [NOTICE.md](NOTICE.md).
