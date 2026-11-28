"""Runner helpers: backend conversion and time coordinates."""

from __future__ import annotations

from datetime import datetime, timezone

import numpy as np
import pytest
import xarray as xr

from windcone.runner import _step_to_dataset, _to_numpy


def test_to_numpy_plain():
    var = xr.DataArray(np.arange(4, dtype=np.float32), dims="x")
    assert np.array_equal(_to_numpy(var), np.arange(4, dtype=np.float32))


def test_to_numpy_torch():
    torch = pytest.importorskip("torch")
    tensor = torch.arange(4, dtype=torch.float32)
    var = xr.DataArray(np.zeros(4, dtype=np.float32), dims="x")
    var.data = tensor.numpy()
    assert np.array_equal(_to_numpy(var), np.arange(4, dtype=np.float32))


def test_step_to_dataset_times():
    lead = np.array([21600, 43200], dtype="timedelta64[s]")
    da = xr.DataArray(
        np.zeros((1, 2, 2, 2, 2), dtype=np.float32),
        coords={
            "batch": [0],
            "lead_time": lead,
            "variable": ["t2m", "msl"],
            "lat": [10.0, 5.0],
            "lon": [0.0, 5.0],
        },
        dims=("batch", "lead_time", "variable", "lat", "lon"),
    )
    init = datetime(2026, 11, 24, 6, tzinfo=timezone.utc)
    ds = _step_to_dataset(da, init)
    assert list(ds.data_vars) == ["t2m", "msl"]
    assert [str(t)[:19] for t in ds["time"].values] == [
        "2026-11-24T12:00:00", "2026-11-24T18:00:00",
    ]
