"""Guards for values that arrive from a URL: run ids, units, forecast length."""

from __future__ import annotations

from datetime import datetime, timezone

from windcone import models, store, tiles
from windcone.config import Settings
from windcone.models import get_spec
from windcone.runner import JobSpec, day_limit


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


def test_capacity_error_reports_ram_and_vram(monkeypatch):
    aurora = get_spec("aurora-1.5-6h")
    monkeypatch.setattr(models, "_mem_total_gb", lambda: 7.7)
    monkeypatch.setattr(models, "_gpu_vram_gb", lambda: 8.6)

    problem = models.capacity_error(aurora, "cuda")
    assert problem is not None
    assert "RAM" in problem and "VRAM" in problem

    monkeypatch.setattr(models, "_mem_total_gb", lambda: 32.0)
    monkeypatch.setattr(models, "_gpu_vram_gb", lambda: 16.0)
    assert models.capacity_error(aurora, "cuda") is None

    monkeypatch.setattr(models, "_gpu_vram_gb", lambda: 8.0)
    assert models.capacity_error(aurora, "cpu") is None
    assert models.capacity_error(get_spec("persistence"), "cuda") is None


def test_job_log_reports_the_download_once(monkeypatch, tmp_path):
    """The download is counted while it runs and summarised once when it ends."""
    monkeypatch.setenv("WINDCONE_DATA", str(tmp_path / "data"))
    monkeypatch.setenv("WINDCONE_WEIGHTS", str(tmp_path / "weights"))
    from windcone import api

    job_id = "test-job"
    with api._LOCK:
        api.JOBS[job_id] = {"job_id": job_id, "state": "queued", "stage": "queued",
                            "progress": 0.0}

    def fake_run(spec, settings, progress):
        progress("downloading", 0.05, source="ifs", files=0, files_total=2,
                 megabytes=0.0, mb_per_s=0.0)
        progress("downloading", 0.15, source="ifs", files=1, files_total=2,
                 megabytes=1.5, mb_per_s=0.5)
        progress("downloading", 0.25, source="ifs", files=2, files_total=2,
                 megabytes=3.0, mb_per_s=0.6)
        progress("rolling_out", 0.25)                  # runner announces the stage first
        progress("rolling_out", 0.4, step=1, steps=2, step_share=0.3)
        progress("rolling_out", 0.7, step=2, steps=2, step_share=0.3)
        progress("writing", 0.98)
        progress("done", 1.0)
        artifact = tmp_path / "run-1" / store.ARTIFACT
        artifact.parent.mkdir(parents=True, exist_ok=True)
        artifact.write_text("x")
        return artifact

    monkeypatch.setattr(api, "run_forecast", fake_run)
    api._worker(job_id, JobSpec("aurora-1.5-6h",
                                datetime(2026, 12, 2, 0, tzinfo=timezone.utc), 1, "ifs"))

    job = api.JOBS[job_id]
    texts = [line["text"] for line in job["log"]]
    assert job["state"] == "done"
    assert "скачиваю IFS: 2 файлов" in texts
    assert texts.count("скачиваю IFS") == 0        # the counter line replaces it
    summary = [index for index, text in enumerate(texts) if text.startswith("скачано 2 файлов")]
    assert len(summary) == 1
    assert texts[summary[0]] == "скачано 2 файлов · 3 МБ за 0 с"
    assert texts[summary[0] + 1] == "считаю прогноз"
    assert job["files"] == 2 and job["step"] == 2 and job["step_share"] == 0.3
    assert texts[-1].startswith("готово: ")
    with api._LOCK:
        api.JOBS.pop(job_id)
