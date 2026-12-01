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


def _wavy_dataset():
    """A smooth pressure field so contours actually appear."""
    lat = 90.0 - np.arange(720) * 0.25
    lon = np.arange(1440) * 0.25
    lon_grid, lat_grid = np.meshgrid(lon, lat)
    field = 101000.0 + 900.0 * np.sin(np.radians(lon_grid * 2)) * np.cos(np.radians(lat_grid * 3))
    return xr.Dataset(
        {"msl": (("lat", "lon"), field.astype("float32"))},
        coords={"lat": lat, "lon": lon},
    )


def test_wind_field_encodes_uv(dataset):
    from io import BytesIO

    from PIL import Image

    png = tiles.wind_field_png(dataset, 64, 32)
    image = Image.open(BytesIO(png)).convert("RGBA")
    assert image.size == (64, 32)

    pixels = np.asarray(image)
    u = int(pixels[10, 10, 0])
    v = int(pixels[10, 10, 1])
    assert abs(u - (5.0 * tiles.WIND_SCALE + 128)) <= 1   # dataset has u10m = 5
    assert abs(v - (3.0 * tiles.WIND_SCALE + 128)) <= 1   # dataset has v10m = 3


def test_isobars_continue_across_tiles():
    """Isobars must not break at the tile border (rendered with bleed)."""
    from io import BytesIO

    from PIL import Image

    ds = _wavy_dataset()
    left = np.asarray(Image.open(BytesIO(tiles.render_tile(ds, "msl", 4, 8, 5))).convert("L"),
                      dtype="int16")
    right = np.asarray(Image.open(BytesIO(tiles.render_tile(ds, "msl", 4, 9, 5))).convert("L"),
                       dtype="int16")

    seam = np.abs(left[:, -1] - right[:, 0]).mean()
    assert seam < 12, f"visible seam at the tile border: {seam:.1f}"


def test_available_layers_skip_missing_variables():
    names = ["t2m", "msl", "u10m", "v10m"]
    assert [layer.layer_id for layer in tiles.available_layers(names)] == [
        "t2m", "wind", "msl",
    ]


def test_wind_layer_needs_both_components():
    assert [layer.layer_id for layer in tiles.available_layers(["t2m", "msl", "u10m"])] == [
        "t2m", "msl",
    ]


def test_cloud_alpha_hides_thin_cloud():
    rgba = tiles._rgba(tiles.LAYERS["tcc"], np.array([[0.2, 0.5, 1.0]], dtype="float32"), "frac")
    assert int(rgba[0, 0, 3]) == 0
    assert 0 < int(rgba[0, 1, 3]) < int(rgba[0, 2, 3])
