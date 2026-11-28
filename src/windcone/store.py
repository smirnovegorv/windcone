"""Storage of forecast runs."""

from __future__ import annotations

import json
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .config import Settings

ARTIFACT = "forecast.nc"
META = "meta.json"


def new_run_id(model_id: str, init_time: datetime) -> str:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    return f"{stamp}_{model_id}_{init_time:%Y%m%dT%H%M}"


def run_dir(settings: Settings, run_id: str) -> Path:
    return settings.runs_dir / run_id


def write_meta(path: Path, meta: dict[str, Any]) -> None:
    path.mkdir(parents=True, exist_ok=True)
    (path / META).write_text(json.dumps(meta, ensure_ascii=False, indent=2, default=str),
                             encoding="utf-8")


def read_meta(settings: Settings, run_id: str) -> dict[str, Any] | None:
    path = run_dir(settings, run_id) / META
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def list_runs(settings: Settings) -> list[dict[str, Any]]:
    if not settings.runs_dir.exists():
        return []
    runs = []
    for path in sorted(settings.runs_dir.iterdir(), reverse=True):
        meta = path / META
        if meta.exists():
            data = json.loads(meta.read_text(encoding="utf-8"))
            data["run_id"] = path.name
            runs.append(data)
    return runs


def prune(settings: Settings) -> None:
    """Keep only the newest `keep_runs` completed runs."""
    if settings.keep_runs <= 0 or not settings.runs_dir.exists():
        return
    done = [p for p in sorted(settings.runs_dir.iterdir(), reverse=True)
            if (p / ARTIFACT).exists()]
    for path in done[settings.keep_runs:]:
        shutil.rmtree(path, ignore_errors=True)
