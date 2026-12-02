"""Initial-condition downloads: the tracker that replaces ECMWF's tqdm bars."""

from __future__ import annotations

import pytest

from windcone import ic


def test_tracker_counts_files_and_bytes():
    events: list[tuple] = []
    tracker = ic._Downloads(
        lambda stage, fraction, **extra: events.append((stage, fraction, extra)), 4)

    assert tracker.fraction == 0.0
    assert events == []

    first = tracker.open(total=1000, done=0)
    assert events[-1][0] == ic.DOWNLOAD_STAGE      # a report when the first file starts
    tracker.update(first, 500)
    assert 0.1 <= tracker.fraction <= 0.2         # half of one file out of four

    tracker.update(first, 500)
    tracker.close(first)
    assert tracker.fraction == 0.25
    assert tracker.counters["files"] == 1
    assert tracker.counters["files_total"] == 4
    assert tracker.counters["megabytes"] == 0.0   # a kilobyte is below the rounding


def test_tracker_grows_the_target_when_the_mirror_sends_more_files():
    tracker = ic._Downloads(lambda *args, **kwargs: None, 1)

    for _ in range(3):
        tracker.close(tracker.open(total=10))

    assert tracker.counters["files_total"] == 3
    assert tracker.fraction == 1.0


def test_bar_reports_through_the_tracker():
    tracker = ic._Downloads(lambda *args, **kwargs: None, 1)

    with ic._DownloadBar(tracker, total=10) as bar:
        bar.update(4)
        bar.update(6)
        bar.close()                                # close inside the context is allowed

    assert tracker.counters["files"] == 1
    assert tracker.fraction == 1.0


def test_bar_without_a_job_draws_nothing():
    bar = ic._DownloadBar(None, total=10)
    with bar:
        bar.update(3)
    assert bar._ident is None


def test_hook_wraps_the_ecmwf_download_once(monkeypatch):
    client = pytest.importorskip("ecmwf.opendata.client")
    calls: list[dict] = []
    monkeypatch.setattr(client, "download", lambda *args, **kwargs: calls.append(kwargs))
    monkeypatch.setattr(ic, "_HOOKED", False)

    ic._install_download_hook()
    ic._install_download_hook()                    # the second call must not wrap again
    client.download("https://example.com/a.grib2", "target.grib2")

    assert len(calls) == 1
    assert calls[0]["progress_bar"] is ic._download_bar
