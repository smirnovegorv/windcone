<p align="center"><img src="assets/logo-wordmark.png" alt="windcone" width="640"></p>

# windcone

Self-hosted global AI weather forecasts on your own GPU. One compose file, one
button, real ECMWF initial conditions.

Once a forecast is ready, the web page looks like this. You can switch between
data layers (temperature, wind, cloud cover, precipitation, pressure), choose the
forecast time (the available steps depend on the model), and click anywhere on the
map to open the forecast for that location. The example below shows London with the
temperature layer and wind particles enabled:

![Temperature layer and wind particles with the point forecast for London](docs/screenshots/cover_screenshot.png)

More screenshots are available at the bottom of this README.

Windcone is built on NVIDIA Earth2Studio and uses its weather models. Tested with
Microsoft Aurora 1.5.

## What you get

By running a single command (see Quickstart section below) you get:

- a global 0.25° forecast from Microsoft Aurora 1.5, initialised with ECMWF IFS
  open data — no API key or account required; the forecast runs on your GPU;
- an Open-Meteo GFS preview (`open-meteo-gfs`) that needs no GPU and shows real
  global fields from web data (use it for map previews);
- five layers: temperature, wind, cloud cover, precipitation, pressure;
- labelled isobars and `L`/`H` markers at pressure centres;
- animated wind particles driven by the forecast field;
- a point panel: click anywhere to see every variable for every step;
- an update dialog with model, cycle, horizon, progress and a live log;
- an RU/EN interface switch that remembers the choice and follows the browser
  language on the first visit;
- one `docker compose`, two images, no `make`.

## Requirements

- for full Aurora: an NVIDIA GPU with 16 GB of VRAM. Aurora 1.5 needs about 21 GB
  of GPU-addressable memory, so a 16 GB card works by paging through host memory (a
  few minutes per 6-hour step), and a 12 GB card either pages heavily or stops with
  `CUDA out of memory`; an 8 GB card is below the minimum for 0.25°;
- for `aurora-1.5-6h-lowres`: an 8 GB GPU and 8 GB of container RAM. It runs the
  same checkpoint at 0.5° in bfloat16, so it fits where full Aurora does not, at
  lower detail;
- for full Aurora: at least 32 GB of system RAM, with Docker Desktop's WSL2 VM
  given enough of it (Settings → Resources → Memory). Paging happens through
  host memory: on a 16 GB machine the WSL out-of-memory killer stops the app
  during the run; the server refuses Aurora below 12 GB of container RAM or
  12 GB of VRAM and returns an error instead of letting the OOM killer restart
  it;
- about 25 GB of free disk (the images take about 12 GB unpacked, the weights
  4.8 GB, plus a few runs; the download itself is about 3.7 GB);
- Linux, or Windows 11 with Docker Desktop; the Docker path uses its WSL2
  backend, while the local virtual-environment path needs a WSL shell;
- for the local path only: Python 3.11+;
- for `open-meteo-gfs` only: outbound HTTPS, no GPU and no weights; the coarse
  grid is cached in the data volume. The stock compose file still requests
  `gpus: all` for Aurora, so on a GPU-less host remove that line.

## Models

| Model | What it is | Needs | Output |
|---|---|---|---|
| `persistence` | local Earth2Studio baseline; repeats the initial state | no weights, no GPU | `t2m`, `msl`, `u10m`, `v10m`; cloud cover and precipitation are not offered |
| `aurora-1.5-6h` | local Earth2Studio ML forecast, 0.25° | 4.8 GB weights, IFS initial conditions, 16 GB GPU / 32 GB RAM | all five layers, 90 variables |
| `aurora-1.5-6h-lowres` | the same Aurora checkpoint at an approximate 0.5°; bfloat16 | 4.8 GB weights, IFS initial conditions, 8 GB GPU / 8 GB RAM | all five layers, 90 variables, upscaled to 0.25° |
| `open-meteo-gfs` | Open-Meteo GFS preview, not an ML model | outbound HTTPS only, no GPU or weights | six surface fields on a smoothed 0.25° grid; all five layers |

All four use six-hour steps; the horizon is capped by `WINDCONE_MAX_DAYS`
(4 days by default) and by the model itself. The preview reuses the same jobs,
artifact and tile code as Aurora, so the interface behaves identically.

How accurate are the forecasts? [docs/ACCURACY.md](docs/ACCURACY.md) scores a 24-hour
hindcast against ECMWF and against METAR reports from 11 airports, explains every metric
in plain words, and lists the model's systematic biases.

## Quick start

### Docker

```bash
git clone https://github.com/smirnovegorv/windcone.git
cd windcone
./scripts/docker-up.sh
```

On Windows run `scripts\docker-up.bat` (`.\scripts\docker-up.bat` from
PowerShell) instead; it pulls the same images and does not need a WSL shell.

The script pulls the published images (about 3.7 GB), downloads the Aurora
weights once (4.8 GB), and starts both containers. Open
<http://localhost:8080>, choose a horizon and press **Update forecast**. The first
Aurora forecast takes about 13 minutes on a 16 GB card, while the Open-Meteo
preview finishes in seconds. On an 8 GB card choose `aurora-1.5-6h-lowres`: it
takes a couple of minutes for a day, but is an approximation rather than a
full 0.25° forecast.

| Image | Contents |
|---|---|
| `ghcr.io/smirnovegorv/windcone-engine` | FastAPI, Earth2Studio, Aurora and the Open-Meteo preview |
| `ghcr.io/smirnovegorv/windcone-web` | nginx and the static map page |

Tags are `latest`, `sha-<short>` and `vX.Y.Z`; `WINDCONE_TAG=v0.3.0` pins one.

### Local virtual environment

```bash
git clone https://github.com/smirnovegorv/windcone.git
cd windcone
./scripts/setup.sh
./scripts/check.sh      # tests, an offline run, the API and a map tile
source .venv/bin/activate
windcone init --model aurora-1.5-6h
windcone run --model aurora-1.5-6h --days 1 --source ifs
windcone serve
```

Open <http://localhost:8000>.

`windcone` is not a file in the repository: `pip install` creates it in the
environment from the `[project.scripts]` entry point, so activate `.venv` or call
`.venv/bin/windcone` by path.

### Windows

Prerequisites: Windows 11, a recent NVIDIA driver and Docker Desktop with the
WSL2 backend running. Containers still run in Docker Desktop's WSL2 VM, but the
commands run in `cmd.exe` or PowerShell; no WSL shell is needed. From `cmd.exe`:

```bat
git clone https://github.com/smirnovegorv/windcone.git
cd windcone
scripts\docker-up.bat
```

From PowerShell, start it with `.\scripts\docker-up.bat`. `scripts\docker-down.bat`
stops the stack; `scripts\docker-up.bat --build` builds the images from the
checkout instead of pulling them.

Check the GPU is visible first:

```bat
nvidia-smi
docker run --rm --gpus all nvidia/cuda:12.8.1-base-ubuntu24.04 nvidia-smi
```

The local virtual environment path (`scripts/setup.sh` and `windcone serve`) is
Linux-only: run it inside WSL (`wsl` in PowerShell). The shell scripts work
there too. WSL-specific notes for that path:

| Thing | Why | What to do |
|---|---|---|
| Clone into `~`, not `/mnt/c` | `C:` is slow for thousands of small files | `cd ~` before cloning |
| Keep data in `~` too | runs are hundreds of MB each | `export WINDCONE_DATA=~/wc/data` |
| `/tmp` is wiped on WSL restart | weights and runs disappear | never keep them in `/tmp` |
| `localhost` does not open | rare WSL2 port-forwarding glitch | `hostname -I` → `http://<ip>:8000` |
| `nvidia-smi` missing in WSL | old Windows driver | update the NVIDIA driver; no Linux driver needed |
| Docker sees no GPU | Docker Desktop not running or outdated | start and update Docker Desktop |

Native Windows Python is not supported: Earth2Studio and Aurora target Linux.

## Using the map

Layers: temperature (`t2m`), wind (`u10m`/`v10m`), cloud cover (`tcc`),
precipitation (`tp1h`), pressure (`msl`). Units switch in the header: °C/°F, m/s,
km/h, mph, knots, mm/h, in/h, hPa, mmHg, inHg.

The RU/EN switch in the header changes the interface language; the choice is
saved in the browser, and a first visit follows the browser (OS) language.
`?lang=en` or `?lang=ru` opens a link in that language.

**Update forecast** opens a dialog: model, UTC cycle and horizon. The same window
then shows the job stage by stage — the step being computed and the estimated time
left — with a log underneath. It can be minimised; the status pill in the header
brings it back. Jobs run one at a time; Aurora owns the GPU, so a second request
waits in the queue.

The model list also has `open-meteo-gfs`: it downloads the latest GFS surface
fields from [Open-Meteo](https://open-meteo.com/) and interpolates a 12° grid to
0.25°. It is for map/UI work, not a forecast model; one fetch uses 480 API calls
and is cached per 6-hour cycle. Setting `WINDCONE_OPENMETEO_RES=15` (312 calls) or
`20` (180 calls) reduces detail and uses fewer calls; the free Open-Meteo API is
non-commercial and limited to 600 calls per minute, and one requested coordinate
counts as one call. The preview's cloud layer is deliberately smooth: the 12°
grid is interpolated, thin cloud is faded out and dense cloud remains, so it is
useful for the interface but not a substitute for Aurora's 0.25° field.

On an 8 GB card, `aurora-1.5-6h-lowres` runs the same checkpoint at 0.5° in
bfloat16 (about 6.3 GB peak) and interpolates the result back to 0.25° for the
map. After the first IFS download a one-day run takes a couple of minutes; it is
an approximate forecast, noticeably smoother than the full engine, and not a
replacement for running 0.25° on a larger GPU. A day-1 hindcast puts it worse
than persistence on all four headline fields; see [docs/ACCURACY.md](docs/ACCURACY.md)
(section 7) for the measured numbers.

The preview needs no weights, so a plain `docker compose pull && docker compose up -d`
is enough to start the stack without the 4.8 GB weight download; the startup
scripts run `init` because the stack also contains Aurora. On a GPU-less host,
also remove the `gpus: all` line from `compose.yaml`.

The time slider has one tick per model step. Aurora and the Open-Meteo preview
produce fixed six-hour steps, so intermediate hours cannot be requested; the date
and UTC hour are shown above the slider.

Click anywhere to open the point panel: temperature, wind, pressure, cloud cover
and precipitation for every step. **All data** shows every variable in the run —
about 90 for Aurora, six for the preview.

On the pressure layer, every isobar is labelled, and `L`/`H` mark pressure
centres: a point qualifies when it is the local minimum/maximum of the mean sea
level pressure and differs from the surrounding 10° neighbourhood by at least
4 hPa (lows) or 3 hPa (highs) — about one contour interval, so a closed isobar
encloses it.

The URL carries the view, so a link can point at a specific picture:

```
?layer=msl&step=2&lat=59&lon=-25&zoom=4&wind=1
```

`?job=1` opens the forecast dialog on load; `?job=<id>` opens a finished job's log.

Tiles are 256×256 PNGs rendered per zoom level from the 0.25° field and cached on
disk; zooming does not stretch one big image. The **wind** toggle overlays a
canvas with a few thousand particles that move through the u/v field and leave a
fading trail.

## Configuration

Copy `.env.example` to `.env`: `docker compose` reads it for the Docker path, and
the same names work as environment variables for local runs.

| Variable | Default | Meaning |
|---|---|---|
| `WINDCONE_DATA` | `./data` | weights, cache and runs (`/data` in the container) |
| `WINDCONE_MAX_DAYS` | `4` | longest forecast; for Aurora each extra day holds more of the run in RAM |
| `WINDCONE_KEEP_RUNS` | `3` | finished runs kept on disk, `0` keeps all |
| `WINDCONE_TAG` | `latest` | published image tag the compose file pulls |
| `WINDCONE_REGISTRY` | `ghcr.io/smirnovegorv` | image namespace; point it at a fork's packages |
| `WINDCONE_DEVICE` | `cuda` | `cuda` or `cpu` |
| `WINDCONE_IFS_MIRROR` | `google` | `google`, `aws`, `azure` or `ecmwf`; AWS rate-limits bulk prefixes |
| `WINDCONE_IFS_RETRIES` | `5` | retries per mirror request |
| `WINDCONE_IFS_RETRY_AFTER` | `10` | seconds between retries |
| `WINDCONE_OPENMETEO_RES` | `12` | preview grid in degrees: 12° = 480 calls, 15° = 312, 20° = 180 |

If one mirror answers `503`, switch to another:

```bash
export WINDCONE_IFS_MIRROR=azure
```

## CLI

| Command | What it does |
|---|---|
| `windcone models` | models, their step, horizon and whether weights are present |
| `windcone init --model ...` | download and verify weights |
| `windcone run --model ... --days N --source ifs` | run one forecast into `data/runs/` |
| `windcone run --model open-meteo-gfs --days N` | fetch the latest GFS preview from Open-Meteo |
| `windcone serve` | HTTP API and, locally, the web page |
| `windcone runs` | list stored runs |

`init` flags: `--dry-run` (show the plan), `--verify` (checksums only), `--force`
(re-download). `run` also takes `--init 2026-11-29T00:00` to pin the cycle.

## API

| Endpoint | Purpose |
|---|---|
| `GET /health` | status and GPU |
| `GET /v1/models` | models, limits, source and whether weights are present |
| `POST /v1/jobs` | `{model_id, days, source, init_time}` → job; one forecast runs at a time |
| `GET /v1/jobs/{id}` | state, stage, progress, log |
| `GET /v1/runs` | stored runs |
| `GET /v1/runs/{id}` | run metadata |
| `GET /v1/runs/{id}/layers` | layers and time steps |
| `GET /v1/runs/{id}/legend/{layer}?units=` | colour scale |
| `GET /v1/runs/{id}/tiles/{layer}/{step}/{z}/{x}/{y}.png?units=` | map tile |
| `GET /v1/runs/{id}/windfield/{step}.png` | packed u/v field for the particles |
| `GET /v1/runs/{id}/point?lat&lon` | series at a point |
| `GET /v1/runs/{id}/artifact` | NetCDF download |

## How long it takes

| Step | Time |
|---|---|
| `./scripts/docker-up.sh` (pull ~3.7 GB + 4.8 GB of weights) | 5–15 min, network-bound |
| weight download inside it (4.8 GB) | 3–10 min |
| IFS initial conditions (164 GRIB files, ~75 MB) | 2–3 min from the google mirror |
| `windcone run --model aurora-1.5-6h --days 1 --source ifs` | 8–13 min on a 16 GB card |
| `windcone run --model aurora-1.5-6h-lowres --days 1 --source ifs` | 1–3 min after the IFS cache, on an 8 GB card |
| `windcone run --model open-meteo-gfs --days 1` (first cycle) | a few seconds plus 480 API calls |
| the same preview run from the cycle cache | ~3 s |

## What to check

| Step | Expected |
|---|---|
| `./scripts/check.sh` | `47 passed` |
| `windcone models` | four models; the two Aurora entries share the same weights/`init` |
| `windcone run --model persistence --days 1` | a `.nc` file with 4 steps |
| `windcone run --model aurora-1.5-6h-lowres --days 1` | a `.nc` file with 4 steps, upscaled to 0.25° |
| `windcone run --model open-meteo-gfs --days 1` | a `.nc` file with 4 steps of real GFS fields |
| `curl localhost:8000/health` | `{"status":"ok","gpu":{...}}` |
| `curl localhost:8000/v1/runs` | a list with your run |
| `.../v1/runs/<id>/point?lat=59.85&lon=30.14` | nearest grid point and a series |
| `.../v1/runs/<id>/tiles/t2m/0/2/2/1.png` | a PNG tile |
| browser | map; five layers for both Aurora modes/open-meteo-gfs, three for persistence; labelled pressure, wind toggle, slider, point panel |
| RU/EN switch | labels change, and a reload keeps the chosen language |
| **Update forecast** | dialog with model, cycle, horizon, progress and log |
| the dialog while it downloads | `downloading IFS: 164 files`, then `N of 164 files · X MB`, with the progress bar moving |
| `docker compose logs app` during a download | one line per stage; no half-written tqdm bars |

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `ModelNotReady` | weights are not downloaded | `windcone init --model aurora-1.5-6h` |
| `CUDA out of memory` | full Aurora 1.5 needs ~21 GB of GPU-addressable memory | use a 16 GB card, `aurora-1.5-6h-lowres`, or `open-meteo-gfs`/`persistence` |
| `SourceNotReady` | source not wired or cycle unpublished | `--source ifs`, or wait for the next cycle |
| `503` from ECMWF | mirror overloaded | `export WINDCONE_IFS_MIRROR=azure` |
| Open-Meteo `429` | free API limit: 600 weighted calls/minute, one coordinate is one call | wait a minute; the grid is cached per cycle, or use `WINDCONE_OPENMETEO_RES=15`/`20` |
| Map is grey or empty | WebGL disabled in the browser | enable hardware acceleration |
| Map is one colour | `persistence` or `synthetic` gives a constant field | run Aurora on IFS or choose `open-meteo-gfs` |
| `docker compose` sees no GPU | Docker Desktop or the container toolkit is missing | check `nvidia-smi` inside the container |
| Server restarts during a forecast | Docker/WSL ran out of memory: the app was OOM-killed (`exit 137`) and `restart: unless-stopped` started it again | `docker inspect windcone-app-1 --format "{{.RestartCount}}"`, `wsl -d docker-desktop -- dmesg`, then give Docker Desktop more memory/RAM or run `aurora-1.5-6h-lowres`/`open-meteo-gfs`/`persistence` |
| Tests fail on import | environment not activated | `source .venv/bin/activate` |

## Publishing images

The images are built by `.github/workflows/images.yml` on every push to `main`
and every `v*` tag; pull requests build engine and web against the published
base without pushing. The base image is tagged with a hash of `Dockerfile.base`,
so it is rebuilt only when that file changes; `workflow_dispatch` has a
`rebuild_base` switch for the rest.

If `docker compose pull` fails with `denied`, the GHCR packages are private:
open each package's settings and make it Public (this cannot be undone).
Packages linked to a public repository are often readable anonymously already;
`docker buildx imagetools inspect ghcr.io/smirnovegorv/windcone-engine:latest`
tells you which case you are in.

To publish from a workstation instead: `./scripts/publish.sh v0.3.0` after
`docker login ghcr.io` with a token that has `write:packages`.

## Building images locally

The quick start never builds anything; this section is for work on the images
themselves.

```bash
./scripts/docker-up.sh --build
```

It builds `windcone-base` (Python + PyTorch) first, then engine and web through
[compose.build.yaml](compose.build.yaml). The first build takes about 15–20
minutes; later ones reuse the cached base. `make docker-build` is the same
command.

`scripts/publish.sh` builds the same images and pushes them to GHCR.

## Licences and attribution

Windcone is MIT licensed. The forecast is built from other people's data, and
CC BY 4.0 asks for a credit that names the origin, the dataset, the licence and
the change we made:

| Who | What we show |
|---|---|
| ECMWF IFS open data | `data: ECMWF IFS, © ECMWF, CC BY 4.0 · modified by aurora-1.5-6h` (or `aurora-1.5-6h-lowres`), with links to ECMWF and the licence |
| Open-Meteo (`open-meteo-gfs`) | `weather data by Open-Meteo.com, CC BY 4.0 · interpolated to 0.25°` |
| Basemap | `© OpenStreetMap contributors`, linked to openstreetmap.org/copyright |

The credit sits in the footer of the map, next to the data it describes, and it
follows the run on screen: pick an Aurora run and it credits ECMWF, pick the
preview and it credits Open-Meteo. The same sentence is stored in `meta.json`
(`attribution`) and in the global attributes of the NetCDF, so a downloaded
artifact keeps it — CC BY 4.0 wants the credit to travel with the data.

The full notices, including the model terms and the licences of the libraries,
are in [NOTICE.md](NOTICE.md). ECMWF's logo is not used anywhere: their guidance
allows text attribution only.

## Notes

Weights come from Hugging Face at a pinned revision; `init` reads sizes and
SHA-256 from the API, downloads into `<file>.part` so an interrupted download
resumes, and verifies every checksum.

Sea-ice concentration (`sic`) is not part of ECMWF open data; it is filled with
zeros and recorded in `meta.json` as `"substituted": "sic"`.

Windcone does not replace official forecasts: it is a global AI forecast running
on a consumer GPU for testing and experimental purposes. The Windcone author is
not responsible for any damage caused by following forecasts obtained through the
Windcone app. Use it at your own risk and consult your local official forecasting
services for weather information for any activity where incorrect weather
information could put you at risk.

How the pieces fit together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## More screenshots

Some more views below:

![Temperature layer and point forecast](docs/screenshots/01-temperature.jpg)

Temperature over Europe: mild Atlantic air in the west, frost over Scandinavia and
Siberia. Five layers and switchable units; the point forecast opens on click for
every model step.

![Wind particles](docs/screenshots/02-wind-particles.jpg)

Wind adds particles that follow the real u/v field.

![Pressure layer](docs/screenshots/03-pressure.jpg)

Pressure draws labelled isobars and marks cyclone centres with `L`.

![Update forecast dialog](docs/screenshots/04-refresh.jpg)

The update dialog: model, UTC cycle and horizon.

![Downloading the initial conditions](docs/screenshots/05-download.jpg)

The IFS download is counted file by file — 164 GRIB files, ~75 MB — instead of
sitting on an indeterminate bar.

![Running forecast](docs/screenshots/06-progress.jpg)

The same window while the forecast runs: stage, step, remaining time and the log.