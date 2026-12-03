"""The single boundary of the service: one job in, one artifact out."""

from __future__ import annotations

from dataclasses import asdict, dataclass, replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import numpy as np
import xarray as xr

from . import credits, ic, openmeteo, store
from .config import Settings
from .models import ModelSpec, capacity_error, get_spec, load_model

Progress = Callable[..., None]

# Stage boundaries of the progress bar. The IFS download and one rollout step both
# take on the order of a minute on the reference card, so each counts as one unit;
# the prelude loads the weights and the tail writes the artifact.
PRELUDE = 0.05
TAIL = 0.02


@dataclass(frozen=True)
class JobSpec:
    model_id: str
    init_time: datetime
    days: int
    source: str = "synthetic"


def cycle_floor(moment: datetime, hours: int = 6) -> datetime:
    """Round down to the nearest analysis cycle (00, 06, 12, 18 UTC)."""
    moment = moment.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
    return moment.replace(hour=moment.hour - moment.hour % hours)


def day_limit(model_spec: ModelSpec, settings: Settings) -> int:
    """Longest horizon this deployment allows: model limit or config cap."""
    return max(1, min(model_spec.max_days, settings.max_days))


def _to_numpy(var: xr.DataArray) -> np.ndarray:
    """Convert an Earth2Studio array (torch/cupy backed) into NumPy."""
    accessor = getattr(var, "e2s", None)
    if accessor is not None and hasattr(accessor, "as_numpy"):
        return np.asarray(accessor.as_numpy().data)
    data = getattr(var, "data", var)
    if hasattr(data, "detach"):  # torch tensor
        return np.asarray(data.detach().cpu().float().numpy())
    if hasattr(data, "get"):  # cupy array
        return np.asarray(data.get())
    return np.asarray(data)


def _step_to_dataset(step: xr.DataArray, init_time: datetime) -> xr.Dataset:
    da = step
    for extra in ("batch", "time"):
        if extra in da.dims:
            da = da.isel({extra: 0})
    ds = da.to_dataset(dim="variable")
    leads = np.atleast_1d(ds["lead_time"].values).astype("timedelta64[s]").astype(np.int64)
    base = np.datetime64(init_time.astimezone(timezone.utc).replace(tzinfo=None))
    times = base + np.array(leads, dtype="timedelta64[s]")
    ds = ds.drop_vars("lead_time").assign_coords(time=("lead_time", times))
    return ds.swap_dims({"lead_time": "time"})


def run_forecast(spec: JobSpec, settings: Settings, progress: Progress | None = None) -> Path:
    """Run one forecast and return the path to its NetCDF artifact."""
    report: Progress = progress or (lambda stage, frac, **extra: None)
    model_spec = get_spec(spec.model_id)
    limit = day_limit(model_spec, settings)
    if spec.days > limit:
        raise ValueError(f"{spec.model_id}: at most {limit} days here "
                         f"(WINDCONE_MAX_DAYS={settings.max_days})")

    problem = capacity_error(model_spec, settings.device)
    if problem:
        raise ValueError(problem)

    # Reanalysis and forecast sources only publish 00/06/12/18 UTC cycles.
    # The Open-Meteo preview keeps the nominal cycle, but its fields come from
    # the latest GFS run available upstream.
    if model_spec.provider == "open-meteo":
        spec = replace(spec, source="open-meteo", init_time=cycle_floor(spec.init_time))
    elif spec.source in ("ifs", "gfs"):
        spec = replace(spec, init_time=cycle_floor(spec.init_time))

    steps = max(1, spec.days * 24 // model_spec.step_hours)
    substituted = ""

    # The bar mixes stages by expected wall time; only the GPU path has a download.
    downloading = spec.source in ("ifs", "gfs")
    unit = (1.0 - PRELUDE - TAIL) / (steps + (1 if downloading else 0))
    ic_end = PRELUDE + (unit if downloading else 0.0)
    rollout_end = 1.0 - TAIL

    if model_spec.provider == "open-meteo":
        actual_init = spec.init_time
        report("initial_conditions", 0.10)
        forecast = openmeteo.fetch_forecast(
            actual_init, steps, max_steps=limit * 4,
            cache_dir=settings.cache_dir, progress=report,
        )
    else:
        report("loading_model", 0.01)
        model = load_model(spec.model_id, str(settings.weights_dir), settings.device)

        def ic_progress(stage: str, fraction: float, **extra: Any) -> None:
            report(stage, PRELUDE + (ic_end - PRELUDE) * fraction, **extra)

        report("initial_conditions", PRELUDE)
        x = ic.build(model, spec.source, spec.init_time, settings, progress=ic_progress)
        actual_init = datetime.fromisoformat(x.attrs.get("init_utc", spec.init_time.isoformat()))

        report("rolling_out", ic_end)
        iterator = model.create_iterator(x)

        frames: list[xr.Dataset] = []
        step_share = round((rollout_end - ic_end) / steps, 4)
        for index in range(steps):
            step = next(iterator)
            frames.append(_step_to_dataset(step, actual_init))
            # The iterator only reports whole steps, so step/step count is the finest
            # progress the engine can give; the caller extrapolates the rest.
            report("rolling_out", ic_end + (rollout_end - ic_end) * (index + 1) / steps,
                   step=index + 1, steps=steps, step_share=step_share)

        forecast = xr.concat(frames, dim="time")
        forecast = xr.Dataset({name: xr.DataArray(_to_numpy(var), dims=var.dims,
                                                  coords=var.coords)
                               for name, var in forecast.data_vars.items()})
        if model_spec.native_resolution > 0.25:
            from .lowres import upsample

            forecast = upsample(forecast)
        substituted = x.attrs.get("substituted", "")

    report("writing", 1.0 - TAIL)
    run_id = store.new_run_id(spec.model_id, actual_init)
    path = store.run_dir(settings, run_id)
    path.mkdir(parents=True, exist_ok=True)
    created = datetime.now(timezone.utc).isoformat()
    attribution = credits.for_source(spec.source, spec.model_id)
    # CC BY 4.0 wants the credit to travel with the data, so the downloaded file
    # carries the same text as the footer and meta.json.
    forecast.attrs.update({
        "title": f"windcone forecast, {spec.model_id}",
        "model": spec.model_id,
        "init_time": actual_init.isoformat(),
        "created_at": created,
        "source_data": attribution["dataset"] if attribution else spec.source,
        "licence": attribution["licence"] if attribution else "none",
        "attribution": attribution["text"] if attribution else "",
    })
    forecast.to_netcdf(path / store.ARTIFACT)

    store.write_meta(path, {
        "run_id": run_id,
        "job": {**asdict(spec), "init_time": actual_init.isoformat()},
        "requested_init": spec.init_time.isoformat(),
        "steps": steps,
        "step_hours": model_spec.step_hours,
        "variables": sorted(forecast.data_vars),
        "source": spec.source,
        "native_resolution": model_spec.native_resolution,
        "substituted": substituted,
        "attribution": attribution,
        "created_at": created,
        "artifact": store.ARTIFACT,
    })
    store.prune(settings)

    report("done", 1.0)
    return path / store.ARTIFACT
