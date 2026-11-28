"""Init cycle handling: 6-hour rounding and fallback for unpublished cycles."""

from __future__ import annotations

from datetime import datetime, timezone

from windcone.runner import cycle_floor


def test_cycle_floor_rounds_down():
    moment = datetime(2026, 11, 28, 22, 37, tzinfo=timezone.utc)
    assert cycle_floor(moment) == datetime(2026, 11, 28, 18, 0, tzinfo=timezone.utc)


def test_cycle_floor_keeps_exact_cycle():
    moment = datetime(2026, 11, 28, 6, 0, tzinfo=timezone.utc)
    assert cycle_floor(moment) == moment


def test_cycle_floor_at_midnight():
    moment = datetime(2026, 11, 28, 3, 15, tzinfo=timezone.utc)
    assert cycle_floor(moment) == datetime(2026, 11, 28, 0, 0, tzinfo=timezone.utc)
