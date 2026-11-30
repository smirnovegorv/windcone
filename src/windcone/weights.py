"""Download, resume and verify model weights."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

CHUNK = 1 << 20
HF_API = "https://huggingface.co/api/models/{repo}/tree/{revision}?recursive=true"
HF_FILE = "https://huggingface.co/{repo}/resolve/{revision}/{path}"


# --------------------------------------------------------------------------- colours
class Palette:
    RESET = "\033[0m"
    BOLD = "\033[1m"
    DIM = "\033[2m"
    CYAN = "\033[36m"
    GREEN = "\033[32m"
    YELLOW = "\033[33m"
    RED = "\033[31m"


def _use_colour() -> bool:
    return sys.stdout.isatty() and "NO_COLOR" not in os.environ


def paint(text: str, colour: str, bold: bool = False) -> str:
    if not _use_colour():
        return text
    prefix = (Palette.BOLD if bold else "") + colour
    return f"{prefix}{text}{Palette.RESET}"


def info(text: str) -> None:
    print(f"{paint('•', Palette.CYAN)} {text}")


def ok(text: str) -> None:
    print(f"{paint('✓', Palette.GREEN)} {text}")


def warn(text: str) -> None:
    print(f"{paint('!', Palette.YELLOW)} {text}")


def fail(text: str) -> None:
    print(f"{paint('✗', Palette.RED)} {text}")


# --------------------------------------------------------------------------- formatting
def human_size(num: float) -> str:
    for unit in ("Б", "КБ", "МБ", "ГБ", "ТБ"):
        if abs(num) < 1024 or unit == "ТБ":
            return f"{num:.1f} {unit}".replace(".", ",")
        num /= 1024
    return f"{num:.1f} ТБ"


def human_speed(bytes_per_second: float) -> str:
    return human_size(bytes_per_second) + "/с"


def human_time(seconds: float) -> str:
    seconds = max(0, int(seconds))
    if seconds < 60:
        return f"{seconds} с"
    minutes, rest = divmod(seconds, 60)
    if minutes < 60:
        return f"{minutes}:{rest:02d}"
    hours, minutes = divmod(minutes, 60)
    return f"{hours}:{minutes:02d}:{rest:02d}"


# --------------------------------------------------------------------------- remote files
@dataclass(frozen=True)
class RemoteFile:
    path: str
    size: int | None
    sha256: str | None


def _head_size(url: str) -> int | None:
    request = urllib.request.Request(url, method="HEAD")
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            length = response.headers.get("Content-Length")
            return int(length) if length else None
    except Exception:
        return None


def remote_files(repo: str, revision: str, wanted: tuple[str, ...]) -> dict[str, RemoteFile]:
    """File sizes and sha256 for LFS files, taken from the Hugging Face API."""
    url = HF_API.format(repo=repo, revision=revision)
    try:
        with urllib.request.urlopen(urllib.request.Request(url), timeout=30) as response:
            tree = json.loads(response.read())
    except Exception:
        tree = []

    found: dict[str, RemoteFile] = {}
    for entry in tree:
        path = entry.get("path")
        if path not in wanted:
            continue
        lfs = entry.get("lfs") or {}
        found[path] = RemoteFile(path=path, size=entry.get("size") or lfs.get("size"),
                                 sha256=lfs.get("oid"))

    for path in wanted:
        if path not in found:
            size = _head_size(HF_FILE.format(repo=repo, revision=revision, path=path))
            found[path] = RemoteFile(path=path, size=size, sha256=None)
    return found


# --------------------------------------------------------------------------- download
def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(CHUNK), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _render_bar(done: int, total: int, speed: float) -> None:
    width = 26
    fraction = done / total if total else 0.0
    filled = int(fraction * width)
    bar = "█" * filled + "░" * (width - filled)
    eta = (total - done) / speed if speed > 1 else 0
    line = (f"  {paint(bar, Palette.CYAN)} {fraction * 100:5.1f}%  "
            f"{human_size(done)} / {human_size(total)}  "
            f"{human_speed(speed)}  осталось {human_time(eta)}")
    sys.stdout.write("\r" + line)
    sys.stdout.flush()


def download_file(url: str, dest: Path, expected_size: int | None = None) -> None:
    """Download with resume; writes dest.part and renames on success."""
    part = dest.with_suffix(dest.suffix + ".part")
    offset = part.stat().st_size if part.exists() else 0
    if expected_size and offset == expected_size:
        part.rename(dest)
        return

    request = urllib.request.Request(url)
    if offset:
        request.add_header("Range", f"bytes={offset}-")

    started = time.time()
    last_render = 0.0
    last_step = -10
    speed = 0.0

    with urllib.request.urlopen(request, timeout=60) as response:
        if offset and response.status != 206:
            # The server ignored the Range header; append would corrupt the file.
            offset = 0
        elif offset:
            info(f"продолжаю с {human_size(offset)}")

        total = expected_size
        if total is None:
            length = response.headers.get("Content-Length")
            total = (offset + int(length)) if length else None

        with part.open("ab" if offset else "wb") as handle:
            done = offset
            while True:
                chunk = response.read(CHUNK)
                if not chunk:
                    break
                handle.write(chunk)
                done += len(chunk)
                elapsed = time.time() - started
                if elapsed > 0.3:
                    speed = (done - offset) / elapsed
                now = time.time()
                if total:
                    percent = done / total * 100
                    if sys.stdout.isatty():
                        if now - last_render > 0.15:
                            _render_bar(done, total, speed)
                            last_render = now
                    elif percent >= last_step + 10:
                        last_step = int(percent // 10) * 10
                        print(f"  {last_step:3d}%  {human_size(done)} / {human_size(total)}  "
                              f"{human_speed(speed)}")
                elif now - last_render > 5:
                    last_render = now
                    print(f"  {human_size(done)}  {human_speed(speed)}")

    if total and part.stat().st_size != total:
        raise IOError(f"недокачано: {human_size(part.stat().st_size)} из {human_size(total)}")
    if sys.stdout.isatty():
        _render_bar(part.stat().st_size, part.stat().st_size, speed)
        sys.stdout.write("\n")
    part.rename(dest)


# --------------------------------------------------------------------------- init
def init_model(spec, settings, *, force: bool = False, dry_run: bool = False,
               verify_only: bool = False) -> int:
    weights = spec.weights
    if weights is None:
        ok(f"{spec.model_id}: веса не нужны, модель работает без загрузки")
        return 0

    target = settings.weights_dir / spec.weights_dir_name
    target.mkdir(parents=True, exist_ok=True)

    print()
    print(paint(f"windcone init — {spec.model_id}", Palette.BOLD))
    print(f"  {paint('модель', Palette.DIM)}     {spec.description}")
    print(f"  {paint('источник', Palette.DIM)}   {weights.repo} @ {weights.revision[:8]}")
    print(f"  {paint('папка', Palette.DIM)}      {target}")
    print()

    remote = remote_files(weights.repo, weights.revision, weights.files)
    total = sum(f.size or 0 for f in remote.values())
    if total:
        info(f"всего {paint(human_size(total), Palette.BOLD)} в {len(remote)} файлах")
    else:
        warn("не удалось узнать размеры заранее, скорость покажу по ходу")

    missing = [name for name in weights.files
               if not (target / name).exists() or force]
    needed = sum((remote[name].size or 0) for name in missing)
    free = shutil.disk_usage(target).free
    if not verify_only and needed and free < needed * 1.1:
        fail(f"мало места: нужно {human_size(needed)}, свободно {human_size(free)}")
        return 1

    for name in weights.files:
        meta = remote[name]
        dest = target / name
        size_text = human_size(meta.size) if meta.size else "размер неизвестен"

        if dest.exists() and not force and not verify_only:
            ok(f"{name}  {paint(size_text, Palette.DIM)}  уже скачан")
            continue
        if verify_only:
            if not dest.exists():
                fail(f"{name}: файла нет")
                continue
            if meta.sha256:
                actual = _sha256(dest)
                if actual == meta.sha256:
                    ok(f"{name}: контрольная сумма совпадает")
                else:
                    fail(f"{name}: контрольная сумма НЕ совпадает")
            else:
                ok(f"{name}: размер {human_size(dest.stat().st_size)}")
            continue
        if dry_run:
            info(f"[dry-run] скачал бы {name}  {size_text}")
            continue

        info(f"{name}  {paint(size_text, Palette.DIM)}")
        url = HF_FILE.format(repo=weights.repo, revision=weights.revision, path=name)
        try:
            download_file(url, dest, meta.size)
        except KeyboardInterrupt:
            print()
            warn("остановлено. Повторите команду — загрузка продолжится с того же места")
            return 130
        except urllib.error.URLError as exc:
            fail(f"сеть: {exc.reason}")
            return 2

        if meta.sha256:
            digest = _sha256(dest)
            if digest != meta.sha256:
                fail(f"контрольная сумма не совпала, файл {name} удалён")
                dest.unlink(missing_ok=True)
                return 3
            ok(f"{name} — сумма совпала")
        else:
            ok(f"{name} — скачан ({human_size(dest.stat().st_size)})")

    if dry_run:
        print()
        info("это был пробный прогон, ничего не скачано")
        return 0

    manifest = {
        "model_id": spec.model_id,
        "repo": weights.repo,
        "revision": weights.revision,
        "files": {name: {"size": (remote[name].size),
                         "sha256": remote[name].sha256}
                  for name in weights.files},
        "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    (target / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    print()
    ok(f"готово: {spec.model_id} в {target}")
    print(f"  дальше: {paint('windcone run --model ' + spec.model_id, Palette.CYAN)}")
    return 0
