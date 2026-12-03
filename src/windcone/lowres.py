"""Aurora at 0.5 degrees for GPUs that cannot hold the full 0.25 degree grid.

The model itself is unchanged: the initial state and the static fields are
regridded once, the rollout runs at the coarser resolution, and the result is
interpolated back to the store's 0.25 degree contract.  Bfloat16 keeps the
0.5 degree peak below 7 GB on an 8 GB card. This is an explicitly approximate
mode, not a replacement for the full-resolution engine.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
import xarray as xr

from earth2studio.models.auto import Package
from earth2studio.models.px import Aurora1p5_6h
from earth2studio.utils.coords import coord_array

# The wrapper's coordinate arrays are float32; Batch.type() would otherwise cast
# them to float16 and the positional encoding asserts on that.  Keep metadata in
# float32 while the model parameters run in half precision.
_BATCH_TYPE_PATCHED = False


def _patch_batch_type() -> None:
    global _BATCH_TYPE_PATCHED
    if _BATCH_TYPE_PATCHED:
        return

    from aurora.batch import Batch, Metadata

    def type_keep_coords(self, dtype):
        return Batch(
            surf_vars={key: value.type(dtype) for key, value in self.surf_vars.items()},
            static_vars={key: value.type(dtype) for key, value in self.static_vars.items()},
            atmos_vars={key: value.type(dtype) for key, value in self.atmos_vars.items()},
            metadata=Metadata(
                lat=self.metadata.lat,
                lon=self.metadata.lon,
                atmos_levels=self.metadata.atmos_levels,
                time=self.metadata.time,
                rollout_step=self.metadata.rollout_step,
            ),
        )

    Batch.type = type_keep_coords
    _BATCH_TYPE_PATCHED = True


class AuroraLowRes(Aurora1p5_6h):
    """Aurora 1.5 with a coarse spatial coordinate system."""

    def __init__(self, core_model, static_vars, lat: np.ndarray, lon: np.ndarray):
        super().__init__(core_model, static_vars)
        self._coarse_lat = np.asarray(lat, dtype=np.float32)
        self._coarse_lon = np.asarray(lon, dtype=np.float32)

    def input_coords(self):
        base = super().input_coords()
        return coord_array(
            base.dims,
            coords={
                "lead_time": base.coords["lead_time"].values,
                "variable": base.coords["variable"].values,
                "lat": self._coarse_lat,
                "lon": self._coarse_lon,
            },
            dynamic=("batch", "time"),
        )


def _resize(field: torch.Tensor, height: int, width: int) -> torch.Tensor:
    """Bilinear resize of a static field to the coarse grid."""
    resized = F.interpolate(
        field.detach().float()[None, None],
        size=(height, width),
        mode="bilinear",
        align_corners=False,
    )
    return resized[0, 0].contiguous()


def load_lowres(weights_dir: Path, device: str = "cuda", resolution: float = 0.5):
    """Load Aurora and adapt it to a coarser grid.

    The full checkpoint is loaded on the CPU, the static fields are resized, and
    only then is the model moved to the GPU.  CUDA runs use bfloat16, which keeps
    the 0.5 degree activations inside 8 GB without float16's overflow NaNs.
    """
    full = Aurora1p5_6h.load_model(Package(str(weights_dir)))

    rows = round(180 / resolution)
    cols = round(360 / resolution)
    lat = np.linspace(90.0, -90.0 + resolution, rows, dtype=np.float32)
    lon = np.arange(0.0, 360.0, resolution, dtype=np.float32)
    static = {
        key: _resize(value, rows, cols)
        for key, value in full._get_static_vars().items()
    }
    model = AuroraLowRes(full.model, static, lat, lon)
    del full

    if str(device).startswith("cuda"):
        _patch_batch_type()
        model = model.bfloat16()
        model.model.autocast_dtype = torch.bfloat16
        model = model.to(device)
    else:
        model = model.to(device).float()
    model.eval()
    return model


def upsample(forecast: xr.Dataset) -> xr.Dataset:
    """Interpolate a coarse rollout back to the 0.25 degree artifact grid.

    The coarse latitude ends at -89.5 and longitude at 359.5 for 0.5 degrees;
    append the missing pole row and the periodic 360 degree column first so the
    target grid is covered without NaNs.
    """
    lat = forecast["lat"].values
    lon = forecast["lon"].values

    if float(lat[-1]) > -90.0:
        last = forecast.isel(lat=-1, drop=True).expand_dims(lat=[-90.0])
        forecast = xr.concat([forecast, last], dim="lat")
    if float(lon[-1]) < 360.0:
        first = forecast.isel(lon=0, drop=True).expand_dims(lon=[360.0])
        forecast = xr.concat([forecast, first], dim="lon")

    target_lat = np.linspace(90.0, -89.75, 720, dtype=np.float64)
    target_lon = np.linspace(0.0, 359.75, 1440, dtype=np.float64)
    # xarray's interpolator promotes to float64; the artifact contract is float32.
    return forecast.interp(lat=target_lat, lon=target_lon).astype("float32")
