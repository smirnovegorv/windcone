"""The coarse Aurora variant and the artifact-grid upsampling."""

from __future__ import annotations

import numpy as np
import xarray as xr

from windcone.lowres import upsample
from windcone.models import get_spec


def test_lowres_spec_is_the_eight_gigabyte_variant():
    spec = get_spec("aurora-1.5-6h-lowres")
    assert spec.native_resolution == 0.5
    assert spec.min_vram_gb == 8.0
    assert spec.min_ram_gb == 8.0
    assert spec.source == "ifs"


def test_upsample_restores_the_store_grid_and_dtype():
    lat = np.linspace(90.0, -89.5, 360, dtype=np.float64)
    lon = np.linspace(0.0, 359.5, 720, dtype=np.float64)
    data = np.ones((1, 360, 720), dtype=np.float32)
    coarse = xr.Dataset(
        {"t2m": (("time", "lat", "lon"), data)},
        coords={"time": [np.datetime64("2026-12-03T12:00")], "lat": lat, "lon": lon},
    )

    result = upsample(coarse)

    assert result.sizes == {"time": 1, "lat": 720, "lon": 1440}
    assert result["t2m"].dtype == np.float32
    assert np.isfinite(result["t2m"].values).all()
    assert np.allclose(result["t2m"].values, 1.0)
