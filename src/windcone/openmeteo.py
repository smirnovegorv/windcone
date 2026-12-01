"""Real GFS surface fields from Open-Meteo, for map/UI work.

This is deliberately not an Earth2Studio engine: it downloads the latest GFS
surface forecast from the Open-Meteo API, regrids it to the 0.25 degree artifact
layout and returns the same NetCDF shape as a model rollout. No GPU is involved.

The free API is intended for non-commercial use and counts every requested
location as one call (600 per minute). The coarse request grid is therefore
cached per 6-hour cycle: the first run of a cycle downloads it, later runs of
the same cycle are local.

Data are CC BY 4.0, weather data by Open-Meteo.com; GFS itself is NOAA public
domain.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable, Sequence

import numpy as np
import xarray as xr
from scipy.ndimage import map_coordinates

API = "https://api.open-meteo.com/v1/forecast"
MODEL = "gfs_global"
VARIABLES = (
    "temperature_2m",
    "pressure_msl",
    "wind_speed_10m",
    "wind_direction_10m",
    "cloud_cover",
    "precipitation",
)
TARGET_RES = 0.25
TARGET_LAT = 90.0 - np.arange(720) * TARGET_RES
TARGET_LON = np.arange(1440) * TARGET_RES
BATCH = 100  # Open-Meteo accepts up to 100 coordinates per request

Progress = Callable[..., None]


def grid_step() -> float:
    """Coarse request grid in degrees; 12 keeps one fetch under 600 calls."""
    try:
        step = float(os.environ.get("WINDCONE_OPENMETEO_RES", "12"))
    except ValueError:
        step = 12.0
    if step <= 0 or abs(round(180 / step) * step - 180) > 1e-6:
        step = 12.0
    return min(20.0, max(12.0, step))


def _request(latitudes: Sequence[float], longitudes: Sequence[float], max_steps: int) -> list[dict]:
    params = {
        "latitude": ",".join(f"{value:g}" for value in latitudes),
        "longitude": ",".join(f"{value:g}" for value in longitudes),
        "hourly": ",".join(VARIABLES),
        "models": MODEL,
        "wind_speed_unit": "ms",
        "timezone": "UTC",
        "past_days": "1",
        "forecast_days": str(min(16, max(2, max_steps // 4 + 3))),
    }
    url = f"{API}?{urllib.parse.urlencode(params, safe=',')}"
    request = urllib.request.Request(url, headers={"User-Agent": "windcone/0.1"})

    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                payload = json.load(response)
            if isinstance(payload, dict) and payload.get("error"):
                raise RuntimeError(f"Open-Meteo: {payload.get('reason', 'request failed')}")
            return payload if isinstance(payload, list) else [payload]
        except urllib.error.HTTPError as exc:
            detail = ""
            try:
                detail = exc.read().decode("utf-8", "replace")
            except Exception:  # noqa: BLE001 - best-effort error text
                pass
            if exc.code == 429:
                raise RuntimeError(
                    "Open-Meteo rate limit: one preview fetch uses most of the "
                    "600 calls/minute budget; wait a minute and retry"
                ) from exc
            if exc.code in (500, 502, 503, 504) and attempt < 2:
                time.sleep(1.5 * (attempt + 1))
                continue
            raise RuntimeError(f"Open-Meteo: HTTP {exc.code} {detail[:300]}") from exc
        except (urllib.error.URLError, TimeoutError) as exc:
            if attempt < 2:
                time.sleep(1.5 * (attempt + 1))
                continue
            raise RuntimeError(f"Open-Meteo: {exc}") from exc
    raise RuntimeError("Open-Meteo: request failed")


def _time_indices(times: Sequence[str], init_time: datetime, steps: int) -> list[int]:
    lookup = {value: index for index, value in enumerate(times)}
    wanted = [(init_time + timedelta(hours=6 * step)).strftime("%Y-%m-%dT%H:%M")
              for step in range(steps)]
    missing = [value for value in wanted if value not in lookup]
    if missing:
        raise ValueError(
            f"Open-Meteo did not return {missing[0]} UTC; "
            "the requested cycle is outside its forecast window"
        )
    return [lookup[value] for value in wanted]


def _fetch_raw(init_time: datetime, steps: int, progress: Progress) -> np.ndarray:
    step = grid_step()
    lats = np.arange(90.0, -90.0 - step / 2, -step, dtype="float64")
    lons = np.arange(-180.0, 180.0, step, dtype="float64")
    lat_grid, lon_grid = np.meshgrid(lats, lons, indexing="ij")
    flat_lat = lat_grid.ravel()
    flat_lon = lon_grid.ravel()
    total = flat_lat.size
    raw = np.empty((steps, len(lats), len(lons), len(VARIABLES)), dtype="float32")

    first_times: Sequence[str] | None = None
    indices: list[int] | None = None
    batches = (total + BATCH - 1) // BATCH
    for batch in range(batches):
        start = batch * BATCH
        stop = min(total, start + BATCH)
        payload = _request(flat_lat[start:stop], flat_lon[start:stop], steps)
        if len(payload) != stop - start:
            raise RuntimeError(f"Open-Meteo returned {len(payload)} locations, "
                               f"expected {stop - start}")

        for offset, item in enumerate(payload):
            index = start + offset
            row, col = divmod(index, len(lons))
            hourly = item.get("hourly") or {}
            times = hourly.get("time") or []
            if first_times is None:
                first_times = times
                indices = _time_indices(times, init_time, steps)
            if indices is None:
                raise RuntimeError("Open-Meteo returned no hourly times")
            for variable in range(len(VARIABLES)):
                values = hourly.get(VARIABLES[variable]) or []
                raw[:, row, col, variable] = [values[index] for index in indices]

        progress("initial_conditions", 0.10 + 0.65 * (stop / total))

    if first_times is None or indices is None:
        raise RuntimeError("Open-Meteo returned no data")
    return raw


def _cache_path(cache_dir: Path | None, init_time: datetime) -> Path | None:
    if cache_dir is None:
        return None
    return cache_dir / "openmeteo" / f"{init_time:%Y%m%dT%H}_{grid_step():g}.npz"


def _load_or_fetch(init_time: datetime, steps: int, cache_dir: Path | None,
                   progress: Progress) -> np.ndarray:
    path = _cache_path(cache_dir, init_time)
    if path is not None and path.exists():
        try:
            with np.load(path) as cached:
                raw = cached["raw"]
            if raw.ndim == 4 and raw.shape[0] >= steps:
                progress("initial_conditions", 0.80)
                return raw[:steps]
        except Exception:  # noqa: BLE001 - a corrupt cache is a cache miss
            pass

    raw = _fetch_raw(init_time, steps, progress)
    if path is not None:
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_name(path.name + ".tmp.npz")
        np.savez_compressed(temporary, raw=raw)
        temporary.replace(path)
    return raw


def _regrid(field: np.ndarray, rows: np.ndarray, cols: np.ndarray,
            order: int = 1) -> np.ndarray:
    padded = np.concatenate([field, field[:, :1]], axis=1)
    return map_coordinates(padded, [rows, cols], order=order, mode="nearest").astype("float32")


def fetch_forecast(init_time: datetime, steps: int, max_steps: int,
                   cache_dir: Path | None = None,
                   progress: Progress | None = None) -> xr.Dataset:
    """Latest GFS surface fields on the artifact grid, for one job."""
    report: Progress = progress or (lambda stage, fraction, **extra: None)
    init_time = init_time.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
    max_steps = max(steps, max_steps)

    report("initial_conditions", 0.10)
    raw = _load_or_fetch(init_time, max_steps, cache_dir, report)
    raw = raw[:steps]

    step = grid_step()
    shift = int(round(180.0 / step))
    raw = np.roll(raw, -shift, axis=2)  # request lon runs -180..175; artifact runs 0..355

    rows = (90.0 - TARGET_LAT) / step
    cols = TARGET_LON / step
    grid_rows, grid_cols = np.meshgrid(rows, cols, indexing="ij")

    times = [np.datetime64(init_time.replace(tzinfo=None)) + np.timedelta64(6 * index, "h")
             for index in range(steps)]
    fields = {
        "t2m": np.empty((steps, 720, 1440), dtype="float32"),
        "msl": np.empty((steps, 720, 1440), dtype="float32"),
        "u10m": np.empty((steps, 720, 1440), dtype="float32"),
        "v10m": np.empty((steps, 720, 1440), dtype="float32"),
        "tcc": np.empty((steps, 720, 1440), dtype="float32"),
        "tp1h": np.empty((steps, 720, 1440), dtype="float32"),
    }

    for index in range(steps):
        layer = raw[index]
        speed = layer[..., 2]
        direction = np.radians(layer[..., 3])
        # Meteorological direction is where the wind comes from.
        u = -speed * np.sin(direction)
        v = -speed * np.cos(direction)
        values = {
            "t2m": layer[..., 0] + 273.15,
            "msl": layer[..., 1] * 100.0,
            "u10m": u,
            "v10m": v,
            "tcc": np.clip(layer[..., 4] / 100.0, 0.0, 1.0),
            "tp1h": layer[..., 5] / 1000.0,
        }
        for name, field in values.items():
            order = 3 if name == "tcc" else 1
            grid = _regrid(np.asarray(field, dtype="float32"), grid_rows, grid_cols, order=order)
            if name == "tcc":
                grid = np.clip(grid, 0.0, 1.0)
            fields[name][index] = grid
        report("initial_conditions", 0.80 + 0.05 * (index + 1) / steps)

    dataset = xr.Dataset(
        {name: (("time", "lat", "lon"), values) for name, values in fields.items()},
        coords={"time": times, "lat": TARGET_LAT, "lon": TARGET_LON},
        attrs={
            "source": "open-meteo",
            "model": MODEL,
            "init_utc": init_time.isoformat(),
            "substituted": "",
        },
    )
    report("initial_conditions", 0.85)
    return dataset
