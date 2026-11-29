"""Server-side XYZ tiles for the map: field -> 256x256 PNG."""

from __future__ import annotations

import io
import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import xarray as xr
from PIL import Image
from scipy.ndimage import map_coordinates

TILE = 256
# Bump when the rendering changes so cached tiles from older builds are ignored.
TILE_VERSION = 2
RES = 0.25
LAT_TOP = 90.0
LON_MIN = 0.0

# unit families: (factor, offset) applied as value * factor + offset
UNITS: dict[str, dict[str, tuple[float, float]]] = {
    "temp": {"c": (1.0, 0.0), "f": (9 / 5, 32.0)},
    "wind": {"ms": (1.0, 0.0), "kmh": (3.6, 0.0), "mph": (2.23694, 0.0), "kn": (1.94384, 0.0)},
    "precip": {"mmh": (1.0, 0.0), "inh": (1 / 25.4, 0.0)},
    "pressure": {"hpa": (1 / 100, 0.0), "mmhg": (0.750062, 0.0), "inhg": (0.02953, 0.0)},
}


@dataclass(frozen=True)
class Layer:
    layer_id: str
    variable: str
    family: str
    default_unit: str
    vmin: float
    vmax: float
    cmap: str
    label: str
    kind: str = "fill"          # fill | cloud | precip
    alpha_max: float = 1.0


LAYERS: dict[str, Layer] = {
    "t2m": Layer("t2m", "t2m", "temp", "c", -40.0, 40.0, "turbo", "Температура"),
    "wind": Layer("wind", "wind", "wind", "ms", 0.0, 25.0, "viridis", "Ветер"),
    "tcc": Layer("tcc", "tcc", "cloud", "frac", 0.0, 1.0, "Greys", "Облачность",
                 kind="cloud", alpha_max=0.72),
    "tp1h": Layer("tp1h", "tp1h", "precip", "mmh", 0.0, 5.0, "Blues", "Осадки",
                  kind="precip", alpha_max=0.85),
    "msl": Layer("msl", "msl", "pressure", "hpa", 960.0, 1050.0, "coolwarm", "Давление"),
}


def tile_bounds(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    n = 2 ** z
    lon_left = x / n * 360.0 - 180.0
    lon_right = (x + 1) / n * 360.0 - 180.0

    def lat(row: float) -> float:
        return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * row / n))))

    return lat(y), lat(y + 1), lon_left, lon_right


def _field(ds: xr.Dataset, layer: Layer) -> np.ndarray:
    if layer.layer_id == "wind":
        u = ds["u10m"].values.astype("float32")
        v = ds["v10m"].values.astype("float32")
        return np.hypot(u, v)
    values = ds[layer.variable].values.astype("float32")
    if layer.layer_id == "t2m":
        values = values - 273.15  # Aurora works in kelvin, the layer is in celsius
    if layer.layer_id == "tp1h":
        values = values * 1000.0  # ERA5/Aurora precipitation is in metres
    if layer.kind == "cloud":
        values = np.clip(values, 0.0, 1.0)
    return values


def _sample(field: np.ndarray, lat_top: float, lat_bottom: float,
            lon_left: float, lon_right: float, size: int = TILE,
            height: int | None = None) -> np.ndarray:
    shift = int(round(((lon_left % 360.0) / RES))) % field.shape[1]
    rolled = np.roll(field, -shift, axis=1)
    padded = np.concatenate([rolled, rolled[:, :2]], axis=1)

    rows = np.linspace((LAT_TOP - lat_top) / RES, (LAT_TOP - lat_bottom) / RES,
                       height or size)
    cols = np.linspace(0.0, (lon_right - lon_left) / RES, size)
    grid_r, grid_c = np.meshgrid(rows, cols, indexing="ij")
    return map_coordinates(padded, [grid_r, grid_c], order=1, mode="nearest")


WIND_SCALE = 4.0  # encoded = value * WIND_SCALE + 128


def wind_field_png(ds: xr.Dataset, width: int = 512, height: int = 256) -> bytes:
    """Global u/v field packed into RGBA for the client-side streak shader.

    R = u * WIND_SCALE + 128, G = v * WIND_SCALE + 128, B = 0, A = 255.
    The texture is equirectangular: u = (lon + 180) / 360, v = (90 - lat) / 180.
    """
    u = ds["u10m"].values.astype("float32")
    v = ds["v10m"].values.astype("float32")
    us = _sample(u, 90.0, -90.0, -180.0, 180.0, width, height)
    vs = _sample(v, 90.0, -90.0, -180.0, 180.0, width, height)

    red = np.clip(us * WIND_SCALE + 128.0, 0, 255).astype(np.uint8)
    green = np.clip(vs * WIND_SCALE + 128.0, 0, 255).astype(np.uint8)
    blue = np.zeros_like(red)
    alpha = np.full_like(red, 255)

    image = Image.fromarray(np.dstack([red, green, blue, alpha]), mode="RGBA")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


def _convert(values: np.ndarray, layer: Layer, unit: str) -> np.ndarray:
    if layer.family not in UNITS:
        return values
    factor, offset = UNITS[layer.family].get(unit, (1.0, 0.0))
    return values * factor + offset


def _rgba(layer: Layer, values: np.ndarray, unit: str) -> np.ndarray:
    vmin, vmax = layer.vmin, layer.vmax
    if layer.family in UNITS and unit != layer.default_unit:
        factor, offset = UNITS[layer.family][unit]
        vmin, vmax = vmin * factor + offset, vmax * factor + offset

    norm = np.clip((values - vmin) / (vmax - vmin), 0.0, 1.0)
    rgba = (plt.get_cmap(layer.cmap)(norm) * 255).astype(np.uint8)

    if layer.kind == "cloud":
        rgba[..., 3] = (norm * layer.alpha_max * 255).astype(np.uint8)
        rgba[..., :3] = 255
    elif layer.kind == "precip":
        ramp = np.clip(norm * 3.0, 0.0, 1.0)  # hide the drizzle
        rgba[..., 3] = (ramp * layer.alpha_max * 255).astype(np.uint8)
    else:
        rgba[..., 3] = int(layer.alpha_max * 255)
    return rgba


MARGIN = 24  # pixels of bleed on each side, so contours continue across tiles


def _expanded_bounds(z: int, x: int, y: int, margin: int = MARGIN):
    """Tile bounds grown by `margin` pixels on every side, plus the canvas size."""
    n = 2 ** z
    total = TILE * n
    x0 = x * TILE - margin
    y0 = y * TILE - margin
    size = TILE + 2 * margin
    lon_left = x0 / total * 360.0 - 180.0
    lon_right = (x0 + size) / total * 360.0 - 180.0

    def lat(pixel_y: float) -> float:
        return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * pixel_y / total))))

    return lat(y0), lat(y0 + size), lon_left, lon_right, size


def _isobars(ds: xr.Dataset, z: int, x: int, y: int, unit: str) -> Image.Image:
    """Pressure contours for one tile, drawn with bleed and then cropped."""
    lat_top, lat_bottom, lon_left, lon_right, size = _expanded_bounds(z, x, y)
    field = ds["msl"].values.astype("float32")
    values = _convert(
        _sample(field, lat_top, lat_bottom, lon_left, lon_right, size), LAYERS["msl"], unit
    )

    fig = plt.figure(figsize=(size / 100, size / 100), dpi=100)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.axis("off")
    fig.patch.set_alpha(0)
    ax.patch.set_alpha(0)

    if unit == "mmhg":
        levels = np.arange(700, 800, 4)
    elif unit == "inhg":
        levels = np.arange(27.5, 31.5, 0.2)
    else:
        levels = np.arange(960, 1050, 4)

    grid = np.linspace(0, size, size)
    ax.contour(grid, grid, values, levels=levels, colors="#0d1a26",
               linewidths=0.8, alpha=0.85)
    ax.set_xlim(0, size)
    ax.set_ylim(size, 0)

    buffer = io.BytesIO()
    fig.savefig(buffer, format="png", transparent=True, dpi=100)
    plt.close(fig)
    buffer.seek(0)
    overlay = Image.open(buffer).convert("RGBA")
    return overlay.crop((MARGIN, MARGIN, MARGIN + TILE, MARGIN + TILE))


def render_tile(ds: xr.Dataset, layer_id: str, z: int, x: int, y: int,
                unit: str | None = None) -> bytes:
    layer = LAYERS[layer_id]
    unit = unit or layer.default_unit
    lat_top, lat_bottom, lon_left, lon_right = tile_bounds(z, x, y)

    if layer_id == "msl":
        image = _isobars(ds, z, x, y, unit)
    else:
        values = _convert(_field(ds, layer), layer, unit)
        values = _sample(values, lat_top, lat_bottom, lon_left, lon_right)
        rgba = _rgba(layer, values, unit)
        image = Image.fromarray(rgba, mode="RGBA")

    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


UNIT_LABELS = {
    "c": "°C", "f": "°F", "ms": "м/с", "kmh": "км/ч", "mph": "миль/ч", "kn": "узлы",
    "mmh": "мм/ч", "inh": "дюйм/ч", "hpa": "гПа", "mmhg": "мм рт. ст.",
    "inhg": "дюйм рт. ст.", "frac": "доля",
}


@lru_cache(maxsize=32)
def _cmap_stops(cmap: str, steps: int = 12) -> tuple[tuple[int, int, int], ...]:
    colormap = plt.get_cmap(cmap)
    return tuple(tuple(int(c * 255) for c in colormap(i / (steps - 1))[:3]) for i in range(steps))


def legend(layer_id: str, unit: str | None = None) -> dict:
    layer = LAYERS[layer_id]
    unit = unit or layer.default_unit
    vmin, vmax = layer.vmin, layer.vmax
    if layer.family in UNITS and unit != layer.default_unit:
        factor, offset = UNITS[layer.family][unit]
        vmin, vmax = vmin * factor + offset, vmax * factor + offset
    stops = _cmap_stops(layer.cmap)
    return {
        "layer": layer_id,
        "label": layer.label,
        "unit": unit,
        "unit_label": UNIT_LABELS.get(unit, unit),
        "min": round(vmin, 1),
        "max": round(vmax, 1),
        "colors": [f"#{r:02x}{g:02x}{b:02x}" for r, g, b in stops],
    }
