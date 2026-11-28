"""Initial conditions.

v0.1 supports a synthetic source so the whole pipeline can be exercised without
network access. Real sources (ECMWF IFS open data, NOAA GFS) plug in through
Earth2Studio data sources in the next milestone.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

import numpy as np
import xarray as xr

from .config import Settings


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


def build(model: Any, source: str, init_time: datetime, settings: Settings) -> xr.DataArray:
    if source == "synthetic":
        return synthetic(model, init_time)
    if source in ("ifs", "gfs"):
        raise SourceNotReady(
            f"source {source!r} is not wired yet; use --source synthetic for now"
        )
    raise ValueError(f"unknown source {source!r}")
