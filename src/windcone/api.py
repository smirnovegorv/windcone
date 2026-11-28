"""HTTP API: jobs, models, runs, point forecasts."""

from __future__ import annotations

import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import xarray as xr
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from . import store
from .config import Settings
from .models import REGISTRY, ModelNotReady
from .runner import JobSpec, run_forecast

settings = Settings.from_env()
settings.ensure_dirs()

app = FastAPI(title="windcone", version="0.1.0", description="Self-hosted weather forecasts")

JOBS: dict[str, dict[str, Any]] = {}
_LOCK = threading.Lock()


class JobRequest(BaseModel):
    model_id: str = "persistence"
    days: int = Field(default=1, ge=1, le=16)
    source: str = "synthetic"
    init_time: datetime | None = None


def _update(job_id: str, **fields: Any) -> None:
    with _LOCK:
        JOBS[job_id].update(fields)


def _worker(job_id: str, spec: JobSpec) -> None:
    def progress(stage: str, fraction: float) -> None:
        _update(job_id, stage=stage, progress=round(fraction, 3))

    _update(job_id, state="running")
    try:
        artifact = run_forecast(spec, settings, progress)
        _update(job_id, state="done", progress=1.0, run_id=artifact.parent.name,
                artifact=str(artifact))
    except ModelNotReady as exc:
        _update(job_id, state="failed", error=str(exc))
    except Exception as exc:  # noqa: BLE001 - surfaced to the client
        _update(job_id, state="failed", error=f"{type(exc).__name__}: {exc}")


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
    return {"models": [spec.as_dict() for spec in REGISTRY.values()]}


@app.post("/v1/jobs")
def create_job(request: JobRequest) -> dict[str, Any]:
    if request.model_id not in REGISTRY:
        raise HTTPException(404, f"unknown model {request.model_id!r}")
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
    meta = store.read_meta(settings, run_id)
    if meta is None:
        raise HTTPException(404, "unknown run")
    return meta


@app.get("/v1/runs/{run_id}/artifact")
def get_artifact(run_id: str) -> FileResponse:
    path = store.run_dir(settings, run_id) / store.ARTIFACT
    if not path.exists():
        raise HTTPException(404, "artifact not found")
    return FileResponse(path, media_type="application/x-netcdf", filename=f"{run_id}.nc")


@app.get("/v1/runs/{run_id}/point")
def get_point(run_id: str, lat: float, lon: float) -> dict[str, Any]:
    path = store.run_dir(settings, run_id) / store.ARTIFACT
    if not path.exists():
        raise HTTPException(404, "artifact not found")
    with xr.open_dataset(path) as ds:
        lon = lon % 360
        point = ds.sel(lat=lat, lon=lon, method="nearest")
        series = {
            name: [None if v != v else round(float(v), 3) for v in point[name].values]
            for name in ds.data_vars
        }
        times = [str(t)[:19] for t in ds["time"].values]
        return {"run_id": run_id, "lat": float(point["lat"]), "lon": float(point["lon"]),
                "time": times, "series": series}
