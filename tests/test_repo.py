"""Repository hygiene: a stray UTF-8 BOM breaks TOML parsing inside Docker."""

from __future__ import annotations

import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
SKIP = {".git", ".venv", "data", "runs", "__pycache__", "vendor", ".pytest_cache"}
TEXT = {".toml", ".yaml", ".yml", ".py", ".md", ".sh", ".txt", ".js", ".css", ".html",
        ".bat", ".cmd"}


def test_no_utf8_bom():
    offenders = []
    for path in ROOT.rglob("*"):
        if not path.is_file():
            continue
        if any(part in SKIP for part in path.parts):
            continue
        if path.suffix not in TEXT and not path.name.startswith("Dockerfile"):
            continue
        if path.read_bytes().startswith(b"\xef\xbb\xbf"):
            offenders.append(str(path.relative_to(ROOT)))
    assert not offenders, f"BOM found in: {offenders}"
