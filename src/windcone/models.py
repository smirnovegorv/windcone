"""Registry of forecast engines.

Every engine is an Earth2Studio prognostic model. Adding one is a single line here;
nothing else in the service knows about specific models.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Any

from .config import Settings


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

    def as_dict(self) -> dict[str, Any]:
        return {
            "model_id": self.model_id,
            "step_hours": self.step_hours,
            "max_days": self.max_days,
            "description": self.description,
            "requires_download": self.weights is not None,
            "weights_repo": self.weights.repo if self.weights else None,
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
    ),
}


def get_spec(model_id: str) -> ModelSpec:
    try:
        return REGISTRY[model_id]
    except KeyError:
        raise KeyError(f"unknown model {model_id!r}; known: {', '.join(REGISTRY)}") from None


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
    model = Aurora1p5_6h.load_model(Package(str(path)))
    if device == "cuda":
        model = model.to("cuda")
    model.eval()
    return model
