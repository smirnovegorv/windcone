<p align="center"><img src="assets/logo-wordmark.png" alt="windcone" width="640"></p>

# windcone

Self-hosted global weather forecasts on your own GPU.

Windcone downloads an open AI weather model, fetches the latest initial conditions,
runs a global forecast and serves it as a small web page.

## Quick start

```bash
pip install -e ".[engines]"

windcone init --model aurora-1.5-6h    # 4.8 GB of weights, resumable
windcone run  --model aurora-1.5-6h --days 1
windcone serve                          # API on :8000
```

With Docker:

```bash
docker compose up -d --build
open http://localhost:8080
```

## Downloading weights

```bash
windcone init --model aurora-1.5-6h
```

```
windcone init — aurora-1.5-6h
  модель     Aurora 1.5, 0.25 deg, 6-hourly (Microsoft Research).
  источник   microsoft/aurora @ c1712147
  папка      /home/you/.local/share/windcone/weights/aurora

• всего 4,8 ГБ в 2 файлах
✓ aurora-0.25-v1.5.ckpt  4,7 ГБ  уже скачан
• aurora-0.25-v1.5-static.pickle  142,6 МБ
  ████████████░░░░░░░░░░░░░░  47.1%  67,2 МБ / 142,6 МБ  6,3 МБ/с  осталось 0:12
✓ aurora-0.25-v1.5-static.pickle — сумма совпала

✓ готово: aurora-1.5-6h
  дальше: windcone run --model aurora-1.5-6h
```

What it does:

- reads file sizes and SHA-256 from the Hugging Face API for a **pinned revision**;
- downloads into `<file>.part`, so an interrupted run continues where it stopped;
- verifies every checksum and deletes a corrupted file;
- refuses to start if there is not enough disk space;
- colours messages, and prints 10 % steps when output is not a terminal.

Flags: `--dry-run` (show the plan, download nothing), `--verify` (check checksums
only), `--force` (re-download).

## CLI

| Command | What it does |
|---|---|
| `windcone models` | list engines and whether their weights are present |
| `windcone init --model ...` | download and verify weights |
| `windcone run --model ... --days N` | run one forecast into `data/runs/` |
| `windcone serve` | start the HTTP API |
| `windcone runs` | list stored runs |

## API

| Endpoint | Purpose |
|---|---|
| `GET /health` | status + GPU info |
| `GET /v1/models` | available engines |
| `POST /v1/jobs` | `{model_id, days, source}` → job |
| `GET /v1/jobs/{id}` | state, stage, progress |
| `GET /v1/runs` | stored runs |
| `GET /v1/runs/{id}/point?lat&lon` | time series at a point |
| `GET /v1/runs/{id}/artifact` | NetCDF download |

## Map

![windcone map](assets/map.png)

The web page renders a MapLibre map with an OSM basemap and weather tiles produced
on demand by the API:

| Layer | Field | Units |
|---|---|---|
| Температура | `t2m` | °C, °F |
| Ветер | `u10m`, `v10m` | м/с, км/ч, миль/ч, узлы |
| Облачность | `tcc` | доля |
| Осадки | `tp1h` | мм/ч, дюйм/ч |
| Давление | `msl` | гПа, мм рт. ст., дюйм рт. ст. |

Tiles are 256×256 PNGs rendered per zoom level from the 0.25° field and cached on
disk, so zooming does not stretch a single image. A click on the map opens the
point forecast: key values per step and a table with all 90 variables.

## Status

Working: the service skeleton, the engine registry, job pipeline, storage,
API, weights downloader, web page, and **real initial conditions from ECMWF IFS
open data** (no API key).

Verified against an independent reference run (our own standalone pipeline):
a 24 h global Aurora forecast initialised from 2026-11-24 06 UTC matches to
**RMSE 0.023 K**, max difference 0.25 K.

Notes:

- ECMWF open data mirrors: `aws`, `google`, `azure`, `ecmwf`. AWS occasionally
  answers `503`; set `WINDCONE_IFS_MIRROR=google` when it does.
- Sea-ice concentration (`sic`) is not part of ECMWF open data. It is filled
  with zeros and recorded in `meta.json` as `"substituted": "sic"`.

Next: the map layer.

## What it is not

Windcone does not replace official forecasts. It is an experiment: a global AI
forecast running on a consumer GPU.

## License

MIT. Model weights are distributed by their authors under their own terms —
see [NOTICE.md](NOTICE.md).
