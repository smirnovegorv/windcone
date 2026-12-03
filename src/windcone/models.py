"""Registry of forecast engines.

Every engine is an Earth2Studio prognostic model. Adding one is a single line here;
nothing else in the service knows about specific models.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Any


class ModelNotReady(RuntimeError):
    """Raised when an engine's weights are not available locally."""


@dataclass(frozen=True)
class WeightsSpec:
    """Where a model's weights live and how to download them."""

    repo: str
    revision: str
    files: tuple[str, ...]


@dataclass(frozen=True)
class ModelSpec:
    model_id: str
    cls: str
    step_hours: int
    max_days: int
    description: str
    extra: str | None = None
    weights: WeightsSpec | None = None
    weights_dir_name: str = "aurora"
    variables: tuple[str, ...] | None = None
    min_ram_gb: float = 0.0
    min_vram_gb: float = 0.0
    source: str = "synthetic"
    provider: str = "earth2studio"
    native_resolution: float = 0.25

    def as_dict(self) -> dict[str, Any]:
        return {
            "model_id": self.model_id,
            "step_hours": self.step_hours,
            "max_days": self.max_days,
            "description": self.description,
            "requires_download": self.weights is not None,
            "weights_repo": self.weights.repo if self.weights else None,
            "min_ram_gb": self.min_ram_gb,
            "min_vram_gb": self.min_vram_gb,
            "source": self.source,
            "provider": self.provider,
            "native_resolution": self.native_resolution,
        }


AURORA_WEIGHTS = WeightsSpec(
    repo="microsoft/aurora",
    revision="c171214768997594e1a3fc6b8d9bbb489e9d21ab",
    files=("aurora-0.25-v1.5.ckpt", "aurora-0.25-v1.5-static.pickle"),
)


REGISTRY: dict[str, ModelSpec] = {
    "persistence": ModelSpec(
        model_id="persistence",
        cls="Persistence",
        step_hours=6,
        max_days=4,
        description="Baseline: repeats the initial state (no weights).",
        variables=("t2m", "msl", "u10m", "v10m"),
    ),
    "aurora-1.5-6h": ModelSpec(
        model_id="aurora-1.5-6h",
        cls="Aurora1p5_6h",
        step_hours=6,
        max_days=10,
        description="Aurora 1.5, 0.25 deg, 6-hourly (Microsoft Research).",
        extra="aurora",
        weights=AURORA_WEIGHTS,
        weights_dir_name="aurora",
        min_ram_gb=12.0,
        min_vram_gb=12.0,
        source="ifs",
    ),
    "aurora-1.5-6h-lowres": ModelSpec(
        model_id="aurora-1.5-6h-lowres",
        cls="AuroraLowRes",
        step_hours=6,
        max_days=10,
        description="Aurora 1.5 at 0.5 deg for 8 GB cards; upsized for the map.",
        extra="aurora",
        weights=AURORA_WEIGHTS,
        weights_dir_name="aurora",
        min_ram_gb=8.0,
        min_vram_gb=8.0,
        source="ifs",
        native_resolution=0.5,
    ),
    "open-meteo-gfs": ModelSpec(
        model_id="open-meteo-gfs",
        cls="OpenMeteoGFS",
        step_hours=6,
        max_days=4,
        description="Open-Meteo GFS surface fields, for UI testing (no GPU).",
        provider="open-meteo",
        source="open-meteo",
        variables=("t2m", "msl", "u10m", "v10m", "tcc", "tp1h"),
    ),
}


def get_spec(model_id: str) -> ModelSpec:
    try:
        return REGISTRY[model_id]
    except KeyError:
        raise KeyError(f"unknown model {model_id!r}; known: {', '.join(REGISTRY)}") from None


def _mem_total_gb() -> float:
    """RAM visible in the container, which is the Docker Desktop/WSL VM size."""
    try:
        with open("/proc/meminfo", encoding="ascii") as handle:
            for line in handle:
                if line.startswith("MemTotal:"):
                    return int(line.split()[1]) / (1024 ** 2)
    except OSError:
        pass
    return 0.0


def _gpu_vram_gb() -> float:
    try:
        import torch

        if torch.cuda.is_available():
            return torch.cuda.get_device_properties(0).total_memory / 1e9
    except Exception:  # noqa: BLE001 - torch or CUDA may be absent
        pass
    return 0.0


def capacity_error(spec: ModelSpec, device: str = "cuda") -> str | None:
    """Why this host cannot run the engine, or None when it can.

    Aurora 1.5 needs ~21 GB of GPU-addressable memory. On a small GPU the rest
    has to page through host RAM, and without enough of it the WSL OOM killer
    kills the API process. Refuse the job instead of losing the server.
    """
    if spec.weights is None:
        return None

    problems = []
    ram = _mem_total_gb()
    if spec.min_ram_gb and ram and ram < spec.min_ram_gb:
        problems.append(f"only {ram:.1f} GB RAM is available ({spec.min_ram_gb:g} GB required)")
    if str(device).startswith("cuda") and spec.min_vram_gb:
        vram = _gpu_vram_gb()
        if vram and vram < spec.min_vram_gb:
            problems.append(f"the GPU has {vram:.1f} GB VRAM ({spec.min_vram_gb:g} GB required)")
    if not problems:
        return None
    return (f"{spec.model_id} cannot run here: " + "; ".join(problems)
            + ". Use --model persistence or a host with more memory.")


@lru_cache(maxsize=4)
def load_model(model_id: str, weights_dir: str, device: str = "cuda") -> Any:
    """Load an Earth2Studio model once and keep it in memory."""
    spec = get_spec(model_id)

    if spec.weights is None:
        from collections import OrderedDict

        import numpy as np
        from earth2studio.models.px import Persistence

        # Earth2Studio accepts either a registered grid name or an explicit
        # coordinate mapping; older releases only accept the mapping.
        domain = OrderedDict([
            ("lat", np.linspace(90.0, -89.75, 720, dtype=np.float32)),
            ("lon", np.linspace(0.0, 359.75, 1440, dtype=np.float32)),
        ])
        return Persistence(list(spec.variables or ("t2m", "msl")), domain)

    from pathlib import Path

    from earth2studio.models.auto import Package
    from earth2studio.models.px import Aurora1p5_6h

    path = Path(weights_dir) / spec.weights_dir_name
    if not path.exists() or not any(path.glob("*.ckpt")):
        raise ModelNotReady(
            f"weights for {model_id} are missing in {path}; run `windcone init --model {model_id}`"
        )
    if spec.cls == "AuroraLowRes":
        from .lowres import load_lowres

        return load_lowres(path, device, spec.native_resolution)
    model = Aurora1p5_6h.load_model(Package(str(path)))
    if device == "cuda":
        model = model.to("cuda")
    model.eval()
    return model
