"""Weights downloader: formatting, full download and resume (local server, no network)."""

from __future__ import annotations

import hashlib
import http.server
import threading

import pytest

from windcone import weights


class RangeHandler(http.server.BaseHTTPRequestHandler):
    payload = b""

    def do_GET(self) -> None:  # noqa: N802 - http.server API
        header = self.headers.get("Range")
        if header:
            start = int(header.split("=")[1].split("-")[0])
            body = self.payload[start:]
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{len(self.payload) - 1}/"
                                              f"{len(self.payload)}")
        else:
            body = self.payload
            self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args) -> None:  # silence
        pass


@pytest.fixture()
def server():
    RangeHandler.payload = bytes(range(256)) * 4000  # ~1 MB
    httpd = http.server.HTTPServer(("127.0.0.1", 0), RangeHandler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{httpd.server_address[1]}/file.bin"
    httpd.shutdown()


def test_human_helpers():
    assert weights.human_size(1024) == "1,0 КБ"
    assert weights.human_size(4.7 * 1024 ** 3) == "4,7 ГБ"
    assert weights.human_time(65) == "1:05"
    assert weights.human_time(3725) == "1:02:05"


def test_download_full(server, tmp_path):
    dest = tmp_path / "file.bin"
    weights.download_file(server, dest, len(RangeHandler.payload))
    assert dest.read_bytes() == RangeHandler.payload


def test_download_resumes(server, tmp_path):
    dest = tmp_path / "file.bin"
    part = dest.with_suffix(dest.suffix + ".part")
    half = len(RangeHandler.payload) // 2
    part.write_bytes(RangeHandler.payload[:half])

    weights.download_file(server, dest, len(RangeHandler.payload))

    assert not part.exists()
    assert dest.read_bytes() == RangeHandler.payload
    assert hashlib.sha256(dest.read_bytes()).hexdigest() == \
        hashlib.sha256(RangeHandler.payload).hexdigest()
