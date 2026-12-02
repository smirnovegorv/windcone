"""Attribution: what the licences require, and that the artifact carries it."""

from __future__ import annotations

from datetime import datetime, timezone

import xarray as xr

from windcone import credits, store
from windcone.config import Settings
from windcone.runner import JobSpec, run_forecast


def test_ifs_credit_names_everything_cc_by_4_0_asks_for():
    credit = credits.for_source("ifs", "aurora-1.5-6h")

    assert credit["originator"].endswith("(ECMWF)")
    assert credit["dataset"] == "ECMWF IFS open data"
    assert "Google Cloud" in credit["access"]          # not straight from ECMWF
    assert credit["licence"] == "CC-BY-4.0"
    assert credit["licence_url"] == credits.LICENCE_URL
    assert "aurora-1.5-6h" in credit["modified"]       # the data were modified
    assert "ECMWF" in credit["text"] and "CC-BY-4.0" in credit["text"]
    assert "aurora-1.5-6h" in credit["text"]


def test_open_meteo_credit_flags_the_interpolation():
    credit = credits.for_source("open-meteo", "open-meteo-gfs")

    assert credit["originator"] == "Open-Meteo.com"
    assert credit["licence"] == "CC-BY-4.0"
    assert "interpolat" in credit["modified"]
    assert "Open-Meteo.com" in credit["text"]


def test_synthetic_runs_have_no_credit():
    assert credits.for_source("synthetic", "persistence") is None


def test_artifact_carries_the_credit(monkeypatch, tmp_path):
    settings = Settings(data_dir=tmp_path, runs_dir=tmp_path / "runs",
                        weights_dir=tmp_path / "weights", cache_dir=tmp_path / "cache",
                        max_days=4, keep_runs=3)
    settings.ensure_dirs()

    credit = {"dataset": "ECMWF IFS open data", "licence": "CC-BY-4.0",
              "text": "ECMWF IFS Forecast data, © ECMWF, CC-BY-4.0.",
              "originator": "ECMWF", "access": "", "modified": "", "url": "",
              "licence_url": ""}
    monkeypatch.setattr(credits, "for_source", lambda source, model: credit)

    artifact = run_forecast(
        JobSpec("persistence", datetime(2026, 12, 2, 0, tzinfo=timezone.utc), 1),
        settings,
    )

    meta = store.list_runs(settings)[0]
    assert meta["attribution"] == credit

    with xr.open_dataset(artifact) as ds:
        assert ds.attrs["attribution"] == credit["text"]
        assert ds.attrs["licence"] == "CC-BY-4.0"
        assert ds.attrs["source_data"] == "ECMWF IFS open data"
        assert ds.attrs["model"] == "persistence"
