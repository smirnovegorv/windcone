"""End-to-end smoke test: persistence engine, no weights, no network."""

from __future__ import annotations

from datetime import datetime, timezone

import xarray as xr

from windcone.config import Settings
from windcone.runner import JobSpec, run_forecast


def test_persistence_end_to_end(tmp_path):
    settings = Settings(
        data_dir=tmp_path,
        runs_dir=tmp_path / "runs",
        weights_dir=tmp_path / "weights",
        cache_dir=tmp_path / "cache",
        max_days=4,
        keep_runs=3,
    )
    settings.ensure_dirs()

    stages: list[str] = []
    artifact = run_forecast(
        JobSpec("persistence", datetime(2026, 11, 24, 6, tzinfo=timezone.utc), days=1),
        settings,
        lambda stage, frac, **extra: stages.append(stage),
    )

    assert artifact.exists()
    with xr.open_dataset(artifact) as ds:
        assert ds.sizes["time"] == 4          # 24 h / 6 h steps
        assert "t2m" in ds.data_vars
        assert ds.sizes["lat"] == 720 and ds.sizes["lon"] == 1440
    assert stages[-1] == "done"
