"""Initial conditions from ECMWF IFS open data (no API key) or NOAA GFS."""

from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import xarray as xr

from .config import Settings

SOURCES = {"ifs": "IFS", "gfs": "GFS"}


class SourceNotReady(RuntimeError):
    pass


def _sizes_from_coords(coords: xr.DataArray) -> dict[str, int]:
    return {dim: (1 if dim in ("batch", "time") else coords.sizes[dim]) for dim in coords.dims}


def synthetic(model: Any, init_time: datetime) -> xr.DataArray:
    """A zero field with exactly the coordinates the model expects."""
    template = model.input_coords()
    sizes = _sizes_from_coords(template)
    data = np.zeros([sizes[dim] for dim in template.dims], dtype=np.float32)
    return xr.DataArray(
        data,
        coords={name: template.coords[name].values for name in template.coords},
        dims=template.dims,
    )


def _make_source(name: str):
    import os

    from earth2studio import data as e2s_data

    if name == "ifs":
        mirror = os.environ.get("WINDCONE_IFS_MIRROR", "aws")
        retries = int(os.environ.get("WINDCONE_IFS_RETRIES", "5"))
        retry_after = int(os.environ.get("WINDCONE_IFS_RETRY_AFTER", "10"))
        return e2s_data.IFS(source=mirror, verbose=False,
                            client_kwargs={"maximum_retries": retries,
                                           "retry_after": retry_after})
    if name == "gfs":
        return e2s_data.GFS(verbose=False)
    raise ValueError(f"unknown source {name!r}")


def _source_vocabulary(source) -> set[str]:
    lexicon = getattr(source, "LEXICON", None)
    vocab = getattr(lexicon, "VOCAB", None)
    return set(vocab) if vocab else set()


def _cached_fetch(source_name: str, source, times: list[datetime], variables: list[str],
                  settings: Settings, progress=None) -> xr.DataArray:
    """Fetch from the upstream mirror once per initialisation time."""
    cache_file = settings.cache_dir / source_name / f"{times[-1]:%Y%m%dT%H}.nc"
    if cache_file.exists():
        try:
            with xr.open_dataarray(cache_file) as cached:
                return cached.load()
        except (ValueError, TypeError):
            with xr.open_dataset(cache_file) as cached:
                name = next(iter(cached.data_vars))
                return cached[name].load()
    cache_file.parent.mkdir(parents=True, exist_ok=True)
    if progress:
        progress(f"downloading_{source_name}", 0.0)
    array = source(times, variables)
    array = array.load() if hasattr(array, "load") else array
    if getattr(array, "name", None) is None:
        array = array.rename("fields")
    array.to_netcdf(cache_file)
    return array


def from_source(model: Any, source_name: str, init_time: datetime, settings: Settings,
                progress=None) -> xr.DataArray:
    if source_name not in SOURCES:
        raise ValueError(f"unknown source {source_name!r}")

    template = model.input_coords()
    variables = [str(v) for v in template.coords["variable"].values]

    source = _make_source(source_name)
    vocabulary = _source_vocabulary(source)
    available = [v for v in variables if v in vocabulary]
    missing = [v for v in variables if v not in vocabulary]
    if not available:
        raise SourceNotReady(f"{source_name}: ни одна переменная не найдена в источнике")

    # A cycle that is too fresh is not published yet; step back one cycle at a time.
    last_error: Exception | None = None
    fetched = None
    for _ in range(3):
        times = [init_time - timedelta(hours=6), init_time]
        try:
            fetched = _cached_fetch(source_name, source, times, available, settings, progress)
            break
        except Exception as exc:  # noqa: BLE001 - the source raises many types
            last_error = exc
            init_time = init_time - timedelta(hours=6)
    if fetched is None:
        raise SourceNotReady(f"{source_name}: цикл недоступен ({last_error})")

    if "lat" in fetched.coords:
        fetched = fetched.isel(lat=slice(0, template.sizes["lat"]))

    shape = (1, 1, len(times), len(variables), template.sizes["lat"], template.sizes["lon"])
    data = np.zeros(shape, dtype=np.float32)
    for position, name in enumerate(variables):
        if name in missing:
            continue
        data[0, 0, :, position] = fetched.sel(variable=name).values.astype(np.float32)

    result = xr.DataArray(
        data,
        coords={
            "time": [np.datetime64(init_time.replace(tzinfo=None))],
            "lead_time": template.coords["lead_time"].values,
            "variable": template.coords["variable"].values,
            "lat": template.coords["lat"].values,
            "lon": template.coords["lon"].values,
        },
        dims=("batch", "time", "lead_time", "variable", "lat", "lon"),
    )
    result.attrs["source"] = source_name
    result.attrs["init_utc"] = init_time.isoformat()
    result.attrs["substituted"] = ",".join(missing)
    return result


def build(model: Any, source: str, init_time: datetime, settings: Settings,
          progress=None) -> xr.DataArray:
    if source == "synthetic":
        return synthetic(model, init_time)
    return from_source(model, source, init_time, settings, progress)
