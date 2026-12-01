"""Open-Meteo preview: grid limits, time selection and the local cache."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import numpy as np

from windcone import openmeteo


def test_grid_step_is_clamped_to_the_free_api_budget(monkeypatch):
    monkeypatch.delenv("WINDCONE_OPENMETEO_RES", raising=False)
    assert openmeteo.grid_step() == 12.0

    monkeypatch.setenv("WINDCONE_OPENMETEO_RES", "15")
    assert openmeteo.grid_step() == 15.0

    monkeypatch.setenv("WINDCONE_OPENMETEO_RES", "5")
    assert openmeteo.grid_step() == 12.0


def test_time_indices_pick_six_hourly_steps():
    init = datetime(2026, 12, 1, 12, tzinfo=timezone.utc)
    start = init.replace(hour=0, minute=0) - timedelta(days=1)
    times = [(start + timedelta(hours=hour)).strftime("%Y-%m-%dT%H:%M")
             for hour in range(24 * 3)]

    assert openmeteo._time_indices(times, init, 4) == [36, 42, 48, 54]


def test_fetch_forecast_uses_the_cache(monkeypatch, tmp_path):
    calls = 0
    init = datetime(2026, 12, 1, 12, tzinfo=timezone.utc)
    start = init.replace(hour=0, minute=0) - timedelta(days=1)
    times = [(start + timedelta(hours=hour)).strftime("%Y-%m-%dT%H:%M")
             for hour in range(24 * 9)]

    def fake_request(latitudes, longitudes, max_steps):
        nonlocal calls
        calls += 1
        items = []
        for _ in latitudes:
            hourly = {"time": times}
            hourly["temperature_2m"] = list(range(len(times)))
            hourly["pressure_msl"] = [1013.0] * len(times)
            hourly["wind_speed_10m"] = [10.0] * len(times)
            hourly["wind_direction_10m"] = [90.0] * len(times)
            hourly["cloud_cover"] = [50.0] * len(times)
            hourly["precipitation"] = [1.0] * len(times)
            items.append({"hourly": hourly})
        return items

    monkeypatch.setattr(openmeteo, "_request", fake_request)
    monkeypatch.delenv("WINDCONE_OPENMETEO_RES", raising=False)

    dataset = openmeteo.fetch_forecast(
        init, steps=4, max_steps=16, cache_dir=tmp_path,
    )

    assert dataset.sizes["time"] == 4
    assert dataset.sizes["lat"] == 720
    assert dataset.sizes["lon"] == 1440
    assert set(dataset.data_vars) == {"t2m", "msl", "u10m", "v10m", "tcc", "tp1h"}
    assert np.all(np.isfinite(dataset["t2m"].values))
    assert dataset["t2m"].values[0, 0, 0] == np.float32(36 + 273.15)
    assert dataset["msl"].values[0, 0, 0] == np.float32(101300.0)
    assert dataset["u10m"].values[0, 0, 0] == np.float32(-10.0)
    assert abs(float(dataset["v10m"].values[0, 0, 0])) < 1e-5
    assert dataset["tcc"].values[0, 0, 0] == np.float32(0.5)
    assert dataset["tp1h"].values[0, 0, 0] == np.float32(0.001)
    assert calls == 5  # 480 coordinates in batches of 100

    openmeteo.fetch_forecast(init, steps=2, max_steps=16, cache_dir=tmp_path)
    assert calls == 5  # the raw grid came from the cache
