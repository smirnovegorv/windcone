"""Extrema detection should find a synthetic cyclone and anticyclone."""

import numpy as np

from windcone.isobars import find_extremes


def _gaussian(shape, centre, sigma, amplitude):
    rows, cols = np.mgrid[0:shape[0], 0:shape[1]]
    return amplitude * np.exp(-(((rows - centre[0]) ** 2 + (cols - centre[1]) ** 2) / (2 * sigma**2)))


def test_find_extremes_detects_low_and_high():
    field = np.full((720, 1440), 101325.0)
    field += _gaussian(field.shape, (200, 300), 14, -2500.0)   # deep low
    field += _gaussian(field.shape, (500, 900), 14, +2500.0)   # strong high

    centres = find_extremes(field)
    kinds = {(kind, int(row // 100), int(col // 100)) for row, col, kind, _ in centres}

    assert any(kind == "L" for kind, _, _ in kinds)
    assert any(kind == "H" for kind, _, _ in kinds)


def test_find_extremes_ignores_flat_field():
    field = np.full((720, 1440), 101325.0)
    assert find_extremes(field) == []
