"""Server-side XYZ tiles for the map: field -> 256x256 PNG."""

from __future__ import annotations

import io
import math
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import xarray as xr
from PIL import Image
from scipy.ndimage import map_coordinates

TILE = 256
# Bump when the rendering changes so cached tiles from older builds are ignored.
TILE_VERSION = 7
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
                 kind="cloud", alpha_max=0.5),
    "tp1h": Layer("tp1h", "tp1h", "precip", "mmh", 0.0, 5.0, "Blues", "Осадки",
                  kind="precip", alpha_max=0.85),
    "msl": Layer("msl", "msl", "pressure", "hpa", 960.0, 1050.0, "coolwarm", "Давление"),
}


def layer_variables(layer: Layer) -> tuple[str, ...]:
    """Variables a layer reads from the run artifact."""
    if layer.layer_id == "wind":
        return ("u10m", "v10m")
    return (layer.variable,)


def available_layers(names: Iterable[str]) -> list[Layer]:
    """Layers whose variables are all present in an artifact.

    Persistence runs only carry t2m, msl, u10m and v10m, so their layer list
    must not offer clouds or precipitation.
    """
    present = set(names)
    return [layer for layer in LAYERS.values()
            if all(variable in present for variable in layer_variables(layer))]


def resolve_unit(layer: Layer, unit: str | None) -> str:
    """The requested unit when the layer knows it, otherwise the default."""
    return unit if unit in UNITS.get(layer.family, {}) else layer.default_unit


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


def _mercator_y(lat: float) -> float:
    """Mercator northing for a latitude, in radians of the inverse Gudermannian."""
    return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def _sample(field: np.ndarray, lat_top: float, lat_bottom: float,
            lon_left: float, lon_right: float, size: int = TILE,
            height: int | None = None, mercator: bool = True,
            order: int = 1) -> np.ndarray:
    """Bilinear sample of the 0.25 deg field for a tile or a texture.

    Tiles are drawn in Web Mercator, so the rows are spaced in Mercator northing:
    spacing them linearly in latitude would stretch the field towards the poles and
    put markers off their centres. The wind texture is equirectangular instead.
    """
    shift = int(round(((lon_left % 360.0) / RES))) % field.shape[1]
    rolled = np.roll(field, -shift, axis=1)
    padded = np.concatenate([rolled, rolled[:, :2]], axis=1)

    count = height or size
    if mercator:
        ys = np.linspace(_mercator_y(lat_top), _mercator_y(lat_bottom), count)
        lats = np.degrees(2.0 * np.arctan(np.exp(ys)) - math.pi / 2)
        rows = (LAT_TOP - lats) / RES
    else:
        rows = np.linspace((LAT_TOP - lat_top) / RES, (LAT_TOP - lat_bottom) / RES, count)
    cols = np.linspace(0.0, (lon_right - lon_left) / RES, size)
    grid_r, grid_c = np.meshgrid(rows, cols, indexing="ij")
    return map_coordinates(padded, [grid_r, grid_c], order=order, mode="nearest")


WIND_SCALE = 4.0  # encoded = value * WIND_SCALE + 128


def wind_field_png(ds: xr.Dataset, width: int = 512, height: int = 256) -> bytes:
    """Global u/v field packed into RGBA for the client-side particle layer.

    R = u * WIND_SCALE + 128, G = v * WIND_SCALE + 128, B = 0, A = 255.
    The texture is equirectangular: u = (lon + 180) / 360, v = (90 - lat) / 180.
    """
    u = ds["u10m"].values.astype("float32")
    v = ds["v10m"].values.astype("float32")
    us = _sample(u, 90.0, -90.0, -180.0, 180.0, width, height, mercator=False)
    vs = _sample(v, 90.0, -90.0, -180.0, 180.0, width, height, mercator=False)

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
    factor, offset = UNITS[layer.family][resolve_unit(layer, unit)]
    return values * factor + offset


def _rgba(layer: Layer, values: np.ndarray, unit: str) -> np.ndarray:
    vmin, vmax = layer.vmin, layer.vmax
    unit = resolve_unit(layer, unit)
    if unit != layer.default_unit:
        factor, offset = UNITS[layer.family][unit]
        vmin, vmax = vmin * factor + offset, vmax * factor + offset

    norm = np.clip((values - vmin) / (vmax - vmin), 0.0, 1.0)
    rgba = (plt.get_cmap(layer.cmap)(norm) * 255).astype(np.uint8)

    if layer.kind == "cloud":
        # Thin cloud should not veil the map: hide the first 30% and ramp the
        # remaining cover, so only dense cloud is clearly visible.
        ramp = np.clip((norm - 0.30) / 0.70, 0.0, 1.0)
        rgba[..., 3] = (ramp ** 1.5 * layer.alpha_max * 255).astype(np.uint8)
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


def render_tile(ds: xr.Dataset, layer_id: str, z: int, x: int, y: int,
                unit: str | None = None, extremes=None) -> bytes:
    layer = LAYERS[layer_id]
    unit = resolve_unit(layer, unit)
    lat_top, lat_bottom, lon_left, lon_right = tile_bounds(z, x, y)

    if layer_id == "msl":
        from .isobars import _labelled_isobars

        image = _labelled_isobars(ds, z, x, y, unit, extremes)
    else:
        values = _convert(_field(ds, layer), layer, unit)
        order = 3 if layer.kind == "cloud" else 1
        values = _sample(values, lat_top, lat_bottom, lon_left, lon_right, order=order)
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
    unit = resolve_unit(layer, unit)
    vmin, vmax = layer.vmin, layer.vmax
    if unit != layer.default_unit:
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
