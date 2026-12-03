# Architecture

Windcone is a thin service on top of [Earth2Studio](https://github.com/NVIDIA/earth2studio):
Aurora models, coordinates, initial conditions and IO come from Earth2Studio; jobs,
storage, rendering, API and UI are ours. The `open-meteo-gfs` preview is a separate
data path, not an Earth2Studio model.

## Layers

```
web (nginx)                static page, /api proxied to app
  │
app (FastAPI, GPU for Aurora) api.py: jobs, models, runs, tiles, point
  │
runner.run_forecast(spec)  the only boundary of the system
  ├── models.py            registry: model_id → engine/provider
  ├── ic.py                initial conditions (+ cache)
  ├── openmeteo.py         GPU-free GFS preview from the Open-Meteo API
  └── store.py             runs/<id>/{forecast.nc, meta.json}, retention
```

`run_forecast(spec, settings)` returns the path of a NetCDF file. The API calls it
in a worker thread, one job at a time; Aurora owns the GPU, so a second request
waits in `queued`. Each job keeps a short log — stages, steps, errors — that
`/v1/jobs/{id}` returns and the refresh dialog renders.

Earth2Studio yields only completed steps, so that is the finest progress the engine
can report. The API turns the callbacks into `step`/`steps`, measures the average
step time and exposes `eta_seconds` with the moment it was computed; the dialog
counts the estimate down between polls and fills the bar inside the current step.

The download of the initial conditions is the one part that can be counted exactly:
one GRIB file per grid time and variable. Earth2Studio asks multiurl for them, and
multiurl draws a tqdm bar per file — which, outside a terminal, is a stream of
`\r`-separated fragments that turns the container log into noise. `ic._install_download_hook`
replaces the bar factory with a tracker (`ic._Downloads`) that keeps the same
callbacks, reports `files`, `files_total`, `megabytes` and `mb_per_s` to the job,
and draws nothing. `runner` gives the download the same weight on the bar as one
rollout step, because on the reference card they take about the same wall time.

## Images

`compose.yaml` pulls two published images — `windcone-engine` (FastAPI,
Earth2Studio, Aurora and the Open-Meteo preview) and `windcone-web` (nginx and
the page) — so a fresh checkout builds nothing. `compose.build.yaml` is the
local-build overlay: `scripts/docker-up.sh --build` builds `windcone-base`
(Python + PyTorch) first and passes it as the `BASE` build arg.
`scripts/docker-up.bat` is the same flow for Windows (`cmd.exe` or PowerShell),
and `scripts/docker-down.bat` stops the stack.

`.github/workflows/images.yml` publishes all three to GHCR. The base is tagged
by a hash of `Dockerfile.base` and rebuilt only when that file changes, so engine
builds usually pay only for their own layers. Model weights are not part of any
image: `windcone init` downloads them into the data volume.

## Models

The registry has four entries: the local Earth2Studio engines `persistence`,
`aurora-1.5-6h` and `aurora-1.5-6h-lowres`, and the `open-meteo-gfs` data
preview described below. An engine is an Earth2Studio prognostic model. Adding
one is a single entry in `models.REGISTRY`; the example below would also need
the matching `EXTRAS` and weights:

```python
"pangu-24h": ModelSpec("pangu-24h", "Pangu24", step_hours=24, max_days=10, ...)
```

If the family needs extra dependencies, build the image with
`--build-arg EXTRAS=onnx` instead of `aurora`.

Models with weights declare `min_ram_gb` and `min_vram_gb`; the API and the
runner refuse a job when the container RAM or the GPU cannot meet them, so an
undersized Docker VM fails cleanly instead of being OOM-killed and restarted.

`aurora-1.5-6h-lowres` is the same Aurora checkpoint with a coarse execution
path: the initial state and the 36 static fields are interpolated to 0.5°, the
core runs in bfloat16, and the 90 output fields are interpolated back to 0.25°
before the artifact is written. `native_resolution` in `ModelSpec` drives that
last step. It needs about 6.3 GB of VRAM and is deliberately approximate; it is
not a way to get full-resolution Aurora into 8 GB.

`open-meteo-gfs` is not an Earth2Studio engine. It is registered with
`provider="open-meteo"`; the runner branches before `load_model`/`ic.build` and
fills the same artifact from the latest GFS surface fields. `openmeteo.py`
downloads a coarse grid (12° by default), caches the raw six-hourly values per
cycle in `<cache>/openmeteo/`, interpolates them to 0.25° and converts the units
(°C→K, hPa→Pa, wind speed/direction→u/v, %→fraction, mm→m). It is meant for map
work without a GPU; Open-Meteo data are CC BY 4.0 and the free API counts every
coordinate against 600 calls/minute.

## Artifact contract

```
runs/<run_id>/forecast.nc   dims (time, lat, lon), one data variable per field
runs/<run_id>/meta.json     job, steps, step_hours, variables, source, created_at,
                            native_resolution, attribution
runs/<run_id>/tiles/        rendered tile cache
```

The web layer knows only this contract. `meta.json` is what `/v1/runs` lists.

`attribution` is the CC BY 4.0 credit for the data the run was built from
(`credits.for_source`): originator, dataset, access route, licence and what we
changed. The same text is written into the global attributes of `forecast.nc`
(`attribution`, `licence`, `source_data`, `model`), and the map footer renders it
from `meta.json`, so the credit follows the run being displayed and survives a
download of the artifact.

`/v1/runs/{id}/layers` exposes only layers whose variables exist in the
artifact, so a persistence run does not offer clouds or precipitation; tiles and
the wind field also return 404 instead of a traceback when a variable is absent.

## Data

Initial conditions are fetched once per source, cycle and variable set, and
cached as `<cache>/<source>/<cycle>_<hash>.nc`. Sources: `ifs` (ECMWF open data,
no API key), `gfs`, and `synthetic` (zeros, used by tests). The `open-meteo-gfs`
preview bypasses this path: it fetches its own surface fields.

ECMWF publishes only 00/06/12/18 UTC cycles, so the runner rounds the init time
down and steps back cycle by cycle when one is not published yet.

Sea-ice concentration (`sic`) is absent from ECMWF open data; it is filled with
zeros and recorded in `meta.json`.

## Rendering

The API renders tiles on demand and caches them in `runs/<id>/tiles/`, keyed by
layer, step, unit, zoom, tile and `TILE_VERSION` (bumped whenever the renderer
changes, so stale tiles are ignored).

```
tiles.py       colour layers: sample of the 0.25° field (cubic for cloud), colormap, PNG
isobars.py     pressure: contours, inline labels, L/H centres
api.py         /tiles/... (PNG) and /windfield/... (packed u/v)
web/wind.js    particles on a canvas above the map
```

Cloud tiles are sampled cubically and use a thresholded, gamma-corrected alpha
ramp, so thin cloud is transparent and dense cloud does not veil the map; the
coarse 12° preview field would otherwise look like a white sheet. Tiles are keyed
by `TILE_VERSION`; bump it whenever the renderer changes.

Isobars are drawn on a canvas expanded by `MARGIN` pixels and cropped to the tile,
so lines continue across tile borders instead of breaking at 256 px. Pressure
centres are found once per step on the full field (`isobars.find_extremes`, cached
with `lru_cache`) and each tile draws only the centres that fall inside it.

The wind field is packed into RGBA (`R = u * 4 + 128`, `G = v * 4 + 128`) and
decoded in the browser into a float grid. Particles live in Web Mercator
coordinates, move along the wind with a compressed (square-root) speed, leave a
fading trail, and are drawn in four batched stroke passes per frame.

NetCDF4 datasets are not thread-safe, so reads take a render lock; tiles are
cached, so the first view of a layer is the only one that pays for it.

The point forecast window is a separate browser module: `web/point-forecast.js`
owns its compact meteogram, table, unit formatting and expanded sheet, and
`web/app.js` wires it to the selected map point, the current model step, the
units selector and the language. The number of cells is taken from the `/point`
response, not hard-coded, so the same window works for every model step; long
runs scroll horizontally while the row labels stay fixed.

## Localisation

`web/i18n.js` holds the RU/EN dictionary, plural rules, locale detection and the
translator; `web/app.js` renders every dynamic label through it and formats
numbers and dates with `Intl` for the chosen locale. The language comes from
`?lang=`, then `localStorage`, then `navigator.languages`, and falls back to
English. Job-log lines arrive from the API in Russian; the known ones are
translated in the browser, unknown errors pass through unchanged.
