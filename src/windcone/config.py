"""Configuration, read from the environment."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


def _path(name: str, default: str) -> Path:
    return Path(os.environ.get(name, default)).expanduser()


@dataclass(frozen=True)
class Settings:
    """Everything that can change between deployments."""

    data_dir: Path
    runs_dir: Path
    weights_dir: Path
    cache_dir: Path
    max_days: int = 4
    keep_runs: int = 3
    default_source: str = "ifs"
    device: str = "cuda"

    @classmethod
    def from_env(cls) -> "Settings":
        data = _path("WINDCONE_DATA", "./data")
        return cls(
            data_dir=data,
            runs_dir=_path("WINDCONE_RUNS", str(data / "runs")),
            weights_dir=_path("WINDCONE_WEIGHTS", str(data / "weights")),
            cache_dir=_path("WINDCONE_CACHE", str(data / "cache")),
            max_days=int(os.environ.get("WINDCONE_MAX_DAYS", "4")),
            keep_runs=int(os.environ.get("WINDCONE_KEEP_RUNS", "3")),
            default_source=os.environ.get("WINDCONE_SOURCE", "ifs"),
            device=os.environ.get("WINDCONE_DEVICE", "cuda"),
        )

    def ensure_dirs(self) -> None:
        for path in (self.data_dir, self.runs_dir, self.weights_dir, self.cache_dir):
            path.mkdir(parents=True, exist_ok=True)
