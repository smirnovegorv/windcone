"""Pressure isobars with labels and L/H markers at closed centres."""
from __future__ import annotations

from io import BytesIO

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import xarray as xr
from PIL import Image
from scipy.ndimage import maximum_filter, minimum_filter, uniform_filter

from . import tiles as _t
from .tiles import LAYERS, MARGIN, TILE, _convert, _expanded_bounds, _sample


def find_extremes(field: np.ndarray, *, window: int = 41, peak_window: int = 25,
                  delta_low_pa: float = 400.0, delta_high_pa: float = 300.0,
                  max_points: int = 24) -> list[tuple[int, int, str, float]]:
    """Local pressure extrema strong enough to be enclosed by a closed isobar.

    A point qualifies when it is the strict local min/max inside a `peak_window`
    neighbourhood (25 cells = 6.25 deg at 0.25 deg resolution) and differs from the
    mean of `window` (41 cells = 10.25 deg) by at least 4 hPa (lows) or 3 hPa
    (highs): one contour interval for lows, a little less for broad anticyclones,
    whose gradients are weaker. Broad lows are flat in the middle, so the peak test
    is tighter than the mean test.
    """
    smooth = uniform_filter(field.astype("float64"), size=11)
    low = smooth == minimum_filter(smooth, size=peak_window)
    high = smooth == maximum_filter(smooth, size=peak_window)
    mean = uniform_filter(smooth, size=window)

    candidates: list[tuple[int, int, str, float]] = []
    for row, col in np.argwhere(low | high):
        value = float(smooth[row, col])
        if low[row, col] and mean[row, col] - value >= delta_low_pa:
            candidates.append((int(row), int(col), "L", value))
        elif high[row, col] and value - mean[row, col] >= delta_high_pa:
            candidates.append((int(row), int(col), "H", value))

    # keep the strongest extrema, one per neighbourhood
    candidates.sort(key=lambda item: abs(item[3] - float(smooth.mean())), reverse=True)
    chosen: list[tuple[int, int, str, float]] = []
    for row, col, kind, value in candidates:
        if len(chosen) >= max_points:
            break
        # Euclidean suppression: two centres closer than the window are one system
        if all((row - r) ** 2 + (col - c) ** 2 > window ** 2 for r, c, _, _ in chosen):
            chosen.append((row, col, kind, value))
    return chosen


def _labelled_isobars(ds: xr.Dataset, z: int, x: int, y: int, unit: str,
                      extremes: list[tuple[int, int, str, float]] | None) -> Image.Image:
    lat_top, lat_bottom, lon_left, lon_right, size = _expanded_bounds(z, x, y)
    field = ds["msl"].values.astype("float32")
    values = _convert(_sample(field, lat_top, lat_bottom, lon_left, lon_right, size),
                      LAYERS["msl"], unit)

    fig = plt.figure(figsize=(size / 100, size / 100), dpi=100)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.axis("off")
    fig.patch.set_alpha(0)
    ax.patch.set_alpha(0)

    # Draw the whole bleed canvas and crop the tile out of it afterwards, so that
    # contours and markers continue across tile borders instead of being cut.
    ax.set_xlim(0, size)
    ax.set_ylim(size, 0)

    if unit == "mmhg":
        levels, fmt = np.arange(700, 800, 4), "%d"
    elif unit == "inhg":
        levels, fmt = np.arange(27.5, 31.5, 0.2), "%.1f"
    else:
        levels, fmt = np.arange(960, 1050, 4), "%d"

    grid = np.linspace(0, size, size)
    contours = ax.contour(grid, grid, values, levels=levels, colors="#0d1a26",
                          linewidths=0.8, alpha=0.85)
    ax.clabel(contours, inline=True, fontsize=5.5, fmt=fmt, colors="#0d1a26")

    if extremes:
        merc_top, merc_bottom = _t._mercator_y(lat_top), _t._mercator_y(lat_bottom)
        for row, col, kind, value in extremes:
            lon = _t.LON_MIN + col * _t.RES
            lat = _t.LAT_TOP - row * _t.RES
            # the field is 0..360, the tile window is -180..180 (or shifted): bring them together
            while lon < lon_left - 180.0:
                lon += 360.0
            while lon > lon_left + 180.0:
                lon -= 360.0
            if not (lon_left - 1 <= lon <= lon_right + 1 and lat_bottom - 1 <= lat <= lat_top + 1):
                continue
            px = (lon - lon_left) / (lon_right - lon_left) * size
            py = (_t._mercator_y(lat) - merc_top) / (merc_bottom - merc_top) * size
            if not (-MARGIN <= px <= size + MARGIN and -MARGIN <= py <= size + MARGIN):
                continue
            ax.text(px, py, kind, fontsize=10, fontweight="bold",
                    color="#c0392b" if kind == "L" else "#1f5fa8",
                    ha="center", va="center", zorder=5,
                    bbox={"boxstyle": "circle,pad=0.18", "facecolor": "white",
                          "alpha": 0.75, "edgecolor": "none"})

    buffer = BytesIO()
    fig.savefig(buffer, format="png", transparent=True, dpi=100)
    plt.close(fig)
    buffer.seek(0)
    image = Image.open(buffer).convert("RGBA")
    return image.crop((MARGIN, MARGIN, MARGIN + TILE, MARGIN + TILE))
