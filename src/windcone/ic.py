"""Initial conditions from ECMWF IFS open data (no API key) or NOAA GFS."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timedelta
import functools
import hashlib
import os
import threading
import time
import urllib.error
import urllib.request
from typing import Any, Callable, Iterator

import numpy as np
import xarray as xr

from .config import Settings

SOURCES = {"ifs": "IFS", "gfs": "GFS"}

# Stage name for "the GRIB files are coming down the wire". The source is in the
# detail, so the UI and the log do not need one stage per mirror.
DOWNLOAD_STAGE = "downloading"


class SourceNotReady(RuntimeError):
    pass


# ------------------------------------------------------------------ downloads
#
# Earth2Studio pulls every GRIB file through multiurl, which draws its own tqdm
# bar per file. Outside a terminal those bars are a stream of \r-separated
# fragments: the container log fills with half-written duplicates and the web UI
# learns nothing. So the bars are replaced by a tracker with the same callbacks:
# no drawing, and the byte counts become one number the job can report.

_REPORT_EVERY = 0.4  # seconds between two updates of the job


class _Downloads:
    """Byte and file counters for the files of one initial-condition fetch."""

    def __init__(self, report: Callable[..., None], expected_files: int) -> None:
        self.report = report
        self.expected = max(1, int(expected_files))
        self.files = 0
        self.started = 0
        self.bytes = 0
        self._active: dict[int, list[int]] = {}
        self._next_id = 0
        self._last = 0.0
        self._started_at = time.monotonic()
        self._lock = threading.Lock()

    # Bars call these three; the tracker never holds its lock while reporting.
    def open(self, total: int | None, done: int = 0) -> int:
        with self._lock:
            self._next_id += 1
            ident = self._next_id
            self._active[ident] = [max(int(done), 0), max(int(total or 0), int(done), 0)]
            self.started += 1
        self._publish()
        return ident

    def update(self, ident: int, chunk: int) -> None:
        with self._lock:
            entry = self._active.get(ident)
            if entry is None:
                return
            entry[0] += max(int(chunk), 0)
            self.bytes += max(int(chunk), 0)
        self._publish()

    def close(self, ident: int) -> None:
        with self._lock:
            if self._active.pop(ident, None) is None:
                return
            self.files += 1
            # A variable sometimes needs more than one file (level splits); grow
            # the target instead of letting the bar stall below 100%.
            self.expected = max(self.expected, self.files + len(self._active))
        self._publish(force=True)

    @property
    def fraction(self) -> float:
        with self._lock:
            done = float(self.files)
            for position, size in self._active.values():
                done += min(1.0, position / size) if size else 0.25
            return max(0.0, min(1.0, done / self.expected))

    @property
    def counters(self) -> dict[str, Any]:
        with self._lock:
            seconds = max(0.001, time.monotonic() - self._started_at)
            return {
                "files": self.files,
                "files_total": max(self.expected, self.started),
                "megabytes": round(self.bytes / 1e6, 1),
                "mb_per_s": round(self.bytes / 1e6 / seconds, 1),
            }

    def _publish(self, force: bool = False) -> None:
        now = time.monotonic()
        if not force and now - self._last < _REPORT_EVERY:
            return
        self._last = now
        self.report(DOWNLOAD_STAGE, self.fraction, **self.counters)


class _DownloadBar:
    """Stand-in for the tqdm bar multiurl creates: it reports, it does not draw."""

    def __init__(self, tracker: _Downloads | None, total: int | None = None,
                 initial: int = 0, desc: str | None = None) -> None:
        self._tracker = tracker
        self._ident = tracker.open(total, initial) if tracker else None

    def __enter__(self) -> "_DownloadBar":
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.close()

    def update(self, step: int = 1) -> None:
        if self._tracker is not None and self._ident is not None:
            self._tracker.update(self._ident, step)

    def close(self) -> None:
        if self._tracker is not None and self._ident is not None:
            ident, self._ident = self._ident, None
            self._tracker.close(ident)


_ACTIVE: _Downloads | None = None
_HOOKED = False
_HOOK_LOCK = threading.Lock()


def _download_bar(*, total: int | None = None, initial: int = 0,
                  desc: str | None = None, **_: Any) -> _DownloadBar:
    return _DownloadBar(_ACTIVE, total, initial, desc)


def _install_download_hook() -> None:
    """Send ECMWF's per-file bars to the tracker instead of to the console."""
    global _HOOKED
    with _HOOK_LOCK:
        if _HOOKED:
            return
        try:
            import ecmwf.opendata.client as opendata_client
        except ImportError:  # the IFS source is not installed: nothing to hook
            return
        original = opendata_client.download

        @functools.wraps(original)
        def download(*args: Any, **kwargs: Any):
            kwargs.setdefault("progress_bar", _download_bar)
            return original(*args, **kwargs)

        opendata_client.download = download
        _HOOKED = True


@contextmanager
def _tracking(tracker: _Downloads | None) -> Iterator[None]:
    global _ACTIVE
    _ACTIVE = tracker
    try:
        yield
    finally:
        _ACTIVE = None


def _sizes_from_coords(coords: xr.DataArray) -> dict[str, int]:
    return {dim: (1 if dim in ("batch", "time") else coords.sizes[dim]) for dim in coords.dims}


def synthetic(model: Any, init_time: datetime) -> xr.DataArray:
    """A zero field with exactly the coordinates the model expects."""
    template = model.input_coords()
    sizes = _sizes_from_coords(template)
    data = np.zeros([sizes[dim] for dim in template.dims], dtype=np.float32)
    coords = {name: template.coords[name].values for name in template.coords}
    if "time" in template.dims:
        coords["time"] = [np.datetime64(init_time.replace(tzinfo=None))]
    return xr.DataArray(
        data,
        coords=coords,
        dims=template.dims,
    )


def _make_source(name: str):
    from earth2studio import data as e2s_data

    if name == "ifs":
        _install_download_hook()
        mirror = os.environ.get("WINDCONE_IFS_MIRROR", "google")
        retries = int(os.environ.get("WINDCONE_IFS_RETRIES", "5"))
        retry_after = int(os.environ.get("WINDCONE_IFS_RETRY_AFTER", "10"))
        return e2s_data.IFS(source=mirror, verbose=False,
                            client_kwargs={"maximum_retries": retries,
                                           "retry_after": retry_after})
    if name == "gfs":
        return e2s_data.GFS(verbose=False)
    raise ValueError(f"unknown source {name!r}")


def _source_vocabulary(source) -> set[str]:
    lexicon = getattr(source, "LEXICON", None)
    vocab = getattr(lexicon, "VOCAB", None)
    return set(vocab) if vocab else set()


def _cached_fetch(source_name: str, source, times: list[datetime], variables: list[str],
                  settings: Settings, progress=None) -> xr.DataArray:
    """Fetch from the upstream mirror once per (source, cycle, variable set)."""
    tag = hashlib.sha1(",".join(variables).encode()).hexdigest()[:8]
    cache_file = settings.cache_dir / source_name / f"{times[-1]:%Y%m%dT%H}_{tag}.nc"
    if cache_file.exists():
        try:
            with xr.open_dataarray(cache_file) as cached:
                array = cached.load()
        except (ValueError, TypeError):
            with xr.open_dataset(cache_file) as cached:
                array = cached[next(iter(cached.data_vars))].load()
        if set(map(str, array.coords["variable"].values)) >= set(variables):
            return array
    cache_file.parent.mkdir(parents=True, exist_ok=True)
    # One GRIB file per (time, variable) is what Earth2Studio asks the mirror for.
    expected = max(1, len(times) * len(variables))
    tracker = _Downloads(progress, expected) if progress else None
    if progress:
        progress(DOWNLOAD_STAGE, 0.0, source=source_name, files=0, files_total=expected,
                 megabytes=0.0, mb_per_s=0.0)
    with _tracking(tracker):
        array = source(times, variables)
    if progress:
        done: dict[str, Any] = dict(tracker.counters) if tracker else {"files": 0,
                                                                      "files_total": expected}
        progress(DOWNLOAD_STAGE, 1.0, source=source_name, **done)
    array = array.load() if hasattr(array, "load") else array
    if getattr(array, "name", None) is None:
        array = array.rename("fields")
    array.to_netcdf(cache_file)
    return array


IFS_MIRRORS = {
    "google": "https://storage.googleapis.com/ecmwf-open-data",
    "aws": "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com",
}


def _ifs_cycle_available(init_time: datetime, mirror: str) -> bool | None:
    """Check the mirror for the cycle's index file before downloading anything.

    Earth2Studio fetches asynchronously, so a missing cycle surfaces as a stray
    task error in the middle of a rollout instead of an exception we can catch.
    Only the mirrors with a known base URL can be probed; for the rest (azure,
    ecmwf) this returns None and the caller falls back to retrying the fetch.
    """
    base = IFS_MIRRORS.get(mirror)
    if base is None:
        return None
    stamp = init_time.strftime("%Y%m%d%H%M%S")
    day = init_time.strftime("%Y%m%d")
    hour = init_time.strftime("%H")
    url = f"{base}/{day}/{hour}z/ifs/0p25/oper/{stamp}-0h-oper-fc.index"
    request = urllib.request.Request(url, method="HEAD")
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.status == 200
    except urllib.error.HTTPError as exc:
        return exc.code != 404
    except Exception:
        return None


def from_source(model: Any, source_name: str, init_time: datetime, settings: Settings,
                progress=None) -> xr.DataArray:
    if source_name not in SOURCES:
        raise ValueError(f"unknown source {source_name!r}")

    template = model.input_coords()
    variables = [str(v) for v in template.coords["variable"].values]

    source = _make_source(source_name)
    vocabulary = _source_vocabulary(source)
    available = [v for v in variables if v in vocabulary]
    missing = [v for v in variables if v not in vocabulary]
    if not available:
        raise SourceNotReady(f"{source_name}: ни одна переменная не найдена в источнике")

    # A cycle that is too fresh is not published yet; step back one cycle at a time.
    # The last attempt skips the probe: if the probe itself is wrong, the fetch still
    # happens instead of failing the whole run.
    last_error: Exception | None = None
    fetched = None
    mirror = os.environ.get("WINDCONE_IFS_MIRROR", "google")
    for attempt in range(4):
        if (source_name == "ifs" and attempt < 3
                and _ifs_cycle_available(init_time, mirror) is False):
            init_time = init_time - timedelta(hours=6)
            continue
        times = [init_time - timedelta(hours=6), init_time]
        try:
            fetched = _cached_fetch(source_name, source, times, available, settings, progress)
            break
        except Exception as exc:  # noqa: BLE001 - the source raises many types
            last_error = exc
            init_time = init_time - timedelta(hours=6)
    if fetched is None:
        raise SourceNotReady(f"{source_name}: цикл {init_time:%Y-%m-%d %H:%M} UTC недоступен "
                             f"({last_error or 'не опубликован'})")

    if "lat" in fetched.coords:
        same_shape = (
            fetched.sizes["lat"] == template.sizes["lat"]
            and fetched.sizes["lon"] == template.sizes["lon"]
        )
        if not same_shape:
            # The sources are 0.25° and may include a pole row.  The native
            # models only need that row dropped; the coarse Aurora variant needs
            # an actual interpolation to its grid.
            pole_row = (
                fetched.sizes["lat"] == template.sizes["lat"] + 1
                and fetched.sizes["lon"] == template.sizes["lon"]
            )
            if pole_row:
                fetched = fetched.isel(lat=slice(0, template.sizes["lat"]))
            else:
                fetched = fetched.interp(
                    lat=template.coords["lat"].values,
                    lon=template.coords["lon"].values,
                )

    shape = (1, 1, len(times), len(variables), template.sizes["lat"], template.sizes["lon"])
    data = np.zeros(shape, dtype=np.float32)
    for position, name in enumerate(variables):
        if name in missing:
            continue
        data[0, 0, :, position] = fetched.sel(variable=name).values.astype(np.float32)

    result = xr.DataArray(
        data,
        coords={
            "time": [np.datetime64(init_time.replace(tzinfo=None))],
            "lead_time": template.coords["lead_time"].values,
            "variable": template.coords["variable"].values,
            "lat": template.coords["lat"].values,
            "lon": template.coords["lon"].values,
        },
        dims=("batch", "time", "lead_time", "variable", "lat", "lon"),
    )
    result.attrs["source"] = source_name
    result.attrs["init_utc"] = init_time.isoformat()
    result.attrs["substituted"] = ",".join(missing)
    return result


def build(model: Any, source: str, init_time: datetime, settings: Settings,
          progress=None) -> xr.DataArray:
    if source == "synthetic":
        return synthetic(model, init_time)
    return from_source(model, source, init_time, settings, progress)
