"""Guards for values that arrive from a URL: run ids, units, forecast length."""

from __future__ import annotations

from windcone import store, tiles
from windcone.config import Settings
from windcone.models import get_spec
from windcone.runner import day_limit


def test_run_id_accepts_generated_names():
    assert store.is_run_id("20261129T095008Z_aurora-1.5-6h_20261129T0000")


def test_run_id_rejects_paths():
    for name in ("../data", "runs/../../etc", "", ".hidden", "a" * 100):
        assert not store.is_run_id(name), name


def test_unknown_unit_falls_back_to_default():
    assert tiles.resolve_unit(tiles.LAYERS["t2m"], "../etc") == "c"
    assert tiles.resolve_unit(tiles.LAYERS["t2m"], "f") == "f"
    assert tiles.resolve_unit(tiles.LAYERS["tcc"], None) == "frac"
    assert tiles.legend("msl", "psi")["unit"] == "hpa"


def test_day_limit_is_the_lower_of_model_and_config(tmp_path):
    settings = Settings(data_dir=tmp_path, runs_dir=tmp_path / "runs",
                        weights_dir=tmp_path / "weights", cache_dir=tmp_path / "cache",
                        max_days=2)
    aurora = get_spec("aurora-1.5-6h")
    assert day_limit(aurora, settings) == 2

    wide_open = Settings(data_dir=tmp_path, runs_dir=tmp_path / "runs",
                         weights_dir=tmp_path / "weights", cache_dir=tmp_path / "cache",
                         max_days=30)
    assert day_limit(aurora, wide_open) == aurora.max_days
