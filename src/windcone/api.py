"""HTTP API: jobs, models, runs, tiles and point forecasts."""

from __future__ import annotations

import json
import threading
import uuid
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

import xarray as xr
from fastapi import FastAPI, HTTPException, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from . import store
from . import tiles as tile_render
from .config import Settings
from .models import REGISTRY, ModelNotReady
from .runner import JobSpec, day_limit, run_forecast

settings = Settings.from_env()
settings.ensure_dirs()

app = FastAPI(title="windcone", version="0.1.0", description="Self-hosted weather forecasts")

JOBS: dict[str, dict[str, Any]] = {}
_LOCK = threading.Lock()         # guards JOBS
_JOB_LOCK = threading.Lock()     # a forecast owns the GPU, so run one at a time
_RENDER_LOCK = threading.Lock()  # netCDF4 datasets are not thread-safe


class JobRequest(BaseModel):
    model_id: str = "persistence"
    days: int = Field(default=1, ge=1)
    source: str = "synthetic"
    init_time: datetime | None = None


def _update(job_id: str, **fields: Any) -> None:
    with _LOCK:
        JOBS[job_id].update(fields)


def _worker(job_id: str, spec: JobSpec) -> None:
    def progress(stage: str, fraction: float) -> None:
        _update(job_id, stage=stage, progress=round(fraction, 3))

    # A queued job waits here; the UI shows "queued" until the previous one ends.
    with _JOB_LOCK:
        _update(job_id, state="running")
        try:
            artifact = run_forecast(spec, settings, progress)
            _update(job_id, state="done", progress=1.0, run_id=artifact.parent.name,
                    artifact=str(artifact))
        except (ModelNotReady, ValueError) as exc:
            _update(job_id, state="failed", error=str(exc))
        except Exception as exc:  # noqa: BLE001 - the message goes to the client
            _update(job_id, state="failed", error=f"{type(exc).__name__}: {exc}")


def _run_path(run_id: str) -> Path:
    """Directory of a stored run; anything that is not a plain id is a 404."""
    if not store.is_run_id(run_id):
        raise HTTPException(404, "unknown run")
    return store.run_dir(settings, run_id)


@app.get("/health")
def health() -> dict[str, Any]:
    gpu = None
    try:
        import torch

        if torch.cuda.is_available():
            gpu = {"name": torch.cuda.get_device_name(0),
                   "vram_gb": round(torch.cuda.get_device_properties(0).total_memory / 1e9, 1)}
    except Exception:
        pass
    return {"status": "ok", "gpu": gpu, "runs": len(store.list_runs(settings))}


@app.get("/v1/models")
def models() -> dict[str, Any]:
    return {"models": [{**spec.as_dict(), "days_limit": day_limit(spec, settings)}
                       for spec in REGISTRY.values()]}


@app.post("/v1/jobs")
def create_job(request: JobRequest) -> dict[str, Any]:
    if request.model_id not in REGISTRY:
        raise HTTPException(404, f"unknown model {request.model_id!r}")
    limit = day_limit(REGISTRY[request.model_id], settings)
    if request.days > limit:
        raise HTTPException(400, f"{request.model_id}: {request.days} days requested, "
                                 f"limit is {limit}")

    spec = JobSpec(
        model_id=request.model_id,
        init_time=request.init_time or datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0),
        days=request.days,
        source=request.source,
    )
    job_id = uuid.uuid4().hex[:12]
    with _LOCK:
        JOBS[job_id] = {"job_id": job_id, "state": "queued", "stage": "queued",
                        "progress": 0.0, "job": {**request.model_dump(mode="json")}}
    threading.Thread(target=_worker, args=(job_id, spec), daemon=True).start()
    return {"job_id": job_id, "state": "queued"}


@app.get("/v1/jobs")
def list_jobs() -> dict[str, Any]:
    with _LOCK:
        return {"jobs": list(JOBS.values())}


@app.get("/v1/jobs/{job_id}")
def get_job(job_id: str) -> dict[str, Any]:
    with _LOCK:
        job = JOBS.get(job_id)
    if job is None:
        raise HTTPException(404, "unknown job")
    return job


@app.get("/v1/runs")
def list_runs() -> dict[str, Any]:
    return {"runs": store.list_runs(settings)}


@app.get("/v1/runs/{run_id}")
def get_run(run_id: str) -> dict[str, Any]:
    path = _run_path(run_id)
    meta = path / store.META
    if not meta.exists():
        raise HTTPException(404, "unknown run")
    return json.loads(meta.read_text(encoding="utf-8"))


@app.get("/v1/runs/{run_id}/artifact")
def get_artifact(run_id: str) -> FileResponse:
    path = _run_path(run_id) / store.ARTIFACT
    if not path.exists():
        raise HTTPException(404, "artifact not found")
    return FileResponse(path, media_type="application/x-netcdf", filename=f"{run_id}.nc")


@lru_cache(maxsize=4)
def _open_run(path: str) -> xr.Dataset:
    if not Path(path).exists():
        raise HTTPException(404, "artifact not found")
    return xr.open_dataset(path, decode_times=True)


@app.get("/v1/runs/{run_id}/point")
def get_point(run_id: str, lat: float, lon: float) -> dict[str, Any]:
    path = _run_path(run_id) / store.ARTIFACT
    with _RENDER_LOCK:
        ds = _open_run(str(path))
        point = ds.sel(lat=lat, lon=lon % 360, method="nearest")
        series = {
            name: [None if v != v else round(float(v), 3) for v in point[name].values]
            for name in ds.data_vars
        }
        times = [str(t)[:19] for t in ds["time"].values]
        return {"run_id": run_id, "lat": float(point["lat"]), "lon": float(point["lon"]),
                "time": times, "series": series}


@app.get("/v1/runs/{run_id}/layers")
def get_layers(run_id: str) -> dict[str, Any]:
    path = _run_path(run_id) / store.ARTIFACT
    with _RENDER_LOCK:
        ds = _open_run(str(path))
        steps = [str(t)[:19] for t in ds["time"].values]
    return {
        "steps": steps,
        "layers": [{"id": layer.layer_id, "label": layer.label, "unit": layer.default_unit,
                    "family": layer.family}
                   for layer in tile_render.LAYERS.values()],
    }


@app.get("/v1/runs/{run_id}/legend/{layer}")
def get_legend(run_id: str, layer: str, units: str | None = None) -> dict[str, Any]:
    _run_path(run_id)
    if layer not in tile_render.LAYERS:
        raise HTTPException(404, "unknown layer")
    return tile_render.legend(layer, units)


@lru_cache(maxsize=8)
def _extremes(run_id: str, step: int) -> tuple:
    """Cyclone/anticyclone centres for one step (cached per run and step)."""
    from .isobars import find_extremes

    ds = _open_run(str(_run_path(run_id) / store.ARTIFACT))
    return tuple(find_extremes(ds.isel(time=step)["msl"].values))


@app.get("/v1/runs/{run_id}/windfield/{step}.png")
def get_windfield(run_id: str, step: int, width: int = 512, height: int = 256) -> Response:
    path = _run_path(run_id)
    width = max(64, min(1024, width))
    height = max(32, min(512, height))

    with _RENDER_LOCK:
        ds = _open_run(str(path / store.ARTIFACT))
        index = max(0, min(ds.sizes["time"] - 1, step))
        cache = path / "tiles" / (
            f"windfield_{index}_{width}x{height}_v{tile_render.TILE_VERSION}.png")
        if not cache.exists():
            cache.parent.mkdir(parents=True, exist_ok=True)
            cache.write_bytes(tile_render.wind_field_png(ds.isel(time=index), width, height))
        png = cache.read_bytes()

    return Response(png, media_type="image/png",
                    headers={"Cache-Control": "public, max-age=3600"})


@app.get("/v1/runs/{run_id}/tiles/{layer}/{step}/{z}/{x}/{y}.png")
def get_tile(run_id: str, layer: str, step: int, z: int, x: int, y: int,
             units: str | None = None) -> Response:
    path = _run_path(run_id)
    layer_spec = tile_render.LAYERS.get(layer)
    if layer_spec is None:
        raise HTTPException(404, "unknown layer")
    if z < 0 or z > 8:
        raise HTTPException(400, "zoom out of range")
    if not (0 <= x < 2 ** z and 0 <= y < 2 ** z):
        raise HTTPException(400, "tile out of range")

    unit = tile_render.resolve_unit(layer_spec, units)
    cache = path / "tiles" / f"{layer}_{step}_{unit}_{z}_{x}_{y}_v{tile_render.TILE_VERSION}.png"
    if cache.exists():
        return Response(cache.read_bytes(), media_type="image/png",
                        headers={"Cache-Control": "public, max-age=3600"})

    with _RENDER_LOCK:
        ds = _open_run(str(path / store.ARTIFACT))
        index = max(0, min(ds.sizes["time"] - 1, step))
        png = tile_render.render_tile(ds.isel(time=index), layer, z, x, y, unit,
                                      extremes=_extremes(run_id, index))
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_bytes(png)
    return Response(png, media_type="image/png",
                    headers={"Cache-Control": "public, max-age=3600"})


# Dev convenience: serve the web folder from the same process when it is present.
# In production nginx serves it and proxies /api here.
_WEB_DIR = Path(__file__).resolve().parents[2] / "web"
if _WEB_DIR.exists():
    from fastapi.staticfiles import StaticFiles

    app.mount("/", StaticFiles(directory=str(_WEB_DIR), html=True), name="web")
