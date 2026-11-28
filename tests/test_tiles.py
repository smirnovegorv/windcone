"""Tile rendering: bounds math, colour legends and PNG output."""

from __future__ import annotations

import numpy as np
import pytest
import xarray as xr

from windcone import tiles


def test_tile_bounds_world():
    lat_top, lat_bottom, lon_left, lon_right = tiles.tile_bounds(0, 0, 0)
    assert lon_left == -180.0 and lon_right == 180.0
    assert lat_top == pytest.approx(85.0511, abs=1e-3)
    assert lat_bottom == pytest.approx(-85.0511, abs=1e-3)


def test_tile_bounds_zoom_one():
    lat_top, lat_bottom, lon_left, lon_right = tiles.tile_bounds(1, 1, 0)
    assert lon_left == 0.0 and lon_right == 180.0
    assert lat_top > lat_bottom >= 0  # northern half, equator at the bottom edge


def test_legend_converts_units():
    base = tiles.legend("wind", "ms")
    kmh = tiles.legend("wind", "kmh")
    assert base["max"] == pytest.approx(25.0)
    assert kmh["max"] == pytest.approx(90.0)
    assert kmh["unit_label"] == "км/ч"
    assert len(kmh["colors"]) == 12


def test_legend_temperature_units():
    fahrenheit = tiles.legend("t2m", "f")
    assert fahrenheit["max"] == pytest.approx(104.0)  # 40 C
    assert fahrenheit["unit_label"] == "°F"


@pytest.fixture()
def dataset():
    lat = 90.0 - np.arange(720) * 0.25
    lon = np.arange(1440) * 0.25
    shape = (720, 1440)
    return xr.Dataset(
        {
            "t2m": (("lat", "lon"), np.full(shape, 280.0, dtype="float32")),
            "msl": (("lat", "lon"), np.full(shape, 101000.0, dtype="float32")),
            "u10m": (("lat", "lon"), np.full(shape, 5.0, dtype="float32")),
            "v10m": (("lat", "lon"), np.full(shape, 3.0, dtype="float32")),
            "tcc": (("lat", "lon"), np.full(shape, 0.5, dtype="float32")),
            "tp1h": (("lat", "lon"), np.full(shape, 0.001, dtype="float32")),
        },
        coords={"lat": lat, "lon": lon},
    )


@pytest.mark.parametrize("layer", ["t2m", "wind", "tcc", "tp1h", "msl"])
def test_render_tile_returns_png(dataset, layer):
    png = tiles.render_tile(dataset, layer, z=2, x=2, y=1)
    assert png.startswith(b"\x89PNG")
    assert len(png) > 200
