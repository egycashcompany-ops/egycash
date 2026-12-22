"""One recognizer per process, built once — and never twice at the same time.

WHY THIS EXISTS. `get_recognizer` checked `_recognizer is None` and then built, with nothing
between the two. The service is a `ThreadingHTTPServer`, so two requests arriving together both
saw None and both went on to construct `PaddleRecognizer`, running two of Paddle's native model
loads concurrently in one process. Paddle does not support that and does not fail politely: the
heap is corrupted. Production showed a second `PaddleOCR(` starting just after one finished, then
`free(): invalid next size (normal)`, `malloc(): unaligned tcache chunk detected`,
`munmap_chunk(): invalid pointer`, and the container gone — after which every card submitted to the
public apply page came back «لم نتمكن من قراءة البطاقة», about photographs that were perfectly
sharp.

The real `PaddleRecognizer` is never built here: `get_recognizer` imports `.engine` lazily, so a
stub module in its place is enough to exercise the locking without the models or the 2 GB of wheels
they need. What is real is the concurrency — these are genuine threads racing the genuine function.
"""

from __future__ import annotations

import base64
import json
import os
import socket
import subprocess
import sys
import threading
import time
import types
import urllib.error
import urllib.request
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from nidocr import service as service_module  # noqa: E402


class _CountingRecognizer:
    """Stands in for `PaddleRecognizer`, and records every construction.

    The sleep matters: an instant constructor would let the first thread finish before the second
    even looks, which is the one case the old code survived. A build that takes a moment — as a
    real model load takes seconds — is what opened the window.
    """

    builds = 0
    concurrent = 0
    peak = 0
    _counter_lock = threading.Lock()

    def __init__(self, model_dir: str | None = None) -> None:
        self.model_dir = model_dir
        with _CountingRecognizer._counter_lock:
            _CountingRecognizer.builds += 1
            _CountingRecognizer.concurrent += 1
            _CountingRecognizer.peak = max(_CountingRecognizer.peak, _CountingRecognizer.concurrent)
        try:
            time.sleep(0.05)
        finally:
            with _CountingRecognizer._counter_lock:
                _CountingRecognizer.concurrent -= 1


@pytest.fixture()
def stub_engine(monkeypatch):
    """`.engine` replaced by a stub, and the singleton reset, for each case."""
    module = types.ModuleType("nidocr.engine")
    module.PaddleRecognizer = _CountingRecognizer  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "nidocr.engine", module)
    monkeypatch.setattr(service_module, "_recognizer", None, raising=False)
    _CountingRecognizer.builds = 0
    _CountingRecognizer.concurrent = 0
    _CountingRecognizer.peak = 0
    yield _CountingRecognizer
    monkeypatch.setattr(service_module, "_recognizer", None, raising=False)


def _race(threads: int) -> list[object]:
    """Fire `threads` calls at `get_recognizer` as close to simultaneously as possible."""
    start = threading.Barrier(threads)
    got: list[object] = [None] * threads

    def call(index: int) -> None:
        start.wait()
        got[index] = service_module.get_recognizer()

    workers = [threading.Thread(target=call, args=(i,)) for i in range(threads)]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join(timeout=10)
        assert not worker.is_alive(), "get_recognizer did not return — the build lock deadlocked"
    return got


def test_builds_once_under_a_race(stub_engine):
    """Eight threads, one build. This is the case that used to corrupt the heap."""
    got = _race(8)
    assert stub_engine.builds == 1
    assert stub_engine.peak == 1, "two model loads overlapped — the crash this lock prevents"
    # And everybody got the same object, not one each.
    assert all(item is got[0] for item in got)
    assert got[0] is not None


def test_builds_once_across_repeated_calls(stub_engine):
    """The singleton still holds on the ordinary path, lock or no lock."""
    first = service_module.get_recognizer()
    assert service_module.get_recognizer() is first
    assert service_module.get_recognizer() is first
    assert stub_engine.builds == 1


def test_a_failed_build_is_retried_but_never_concurrently(stub_engine, monkeypatch):
    """A build that raises leaves the singleton unset, and the retry is still serialized.

    The first attempt failing is how the window opened in production even with `OCR_PRELOAD=1`:
    the preload raised, `_recognizer` stayed None, and the next requests raced for it. A retry is
    right — the next caller should get a reader — but it must not race either.
    """
    attempts: list[int] = []
    failing_lock = threading.Lock()

    class _FailsOnce(_CountingRecognizer):
        def __init__(self, model_dir: str | None = None) -> None:
            with failing_lock:
                attempts.append(1)
                first = len(attempts) == 1
            if first:
                time.sleep(0.05)
                raise RuntimeError("model load failed")
            super().__init__(model_dir)

    module = types.ModuleType("nidocr.engine")
    module.PaddleRecognizer = _FailsOnce  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "nidocr.engine", module)

    with pytest.raises(RuntimeError):
        service_module.get_recognizer()
    assert service_module._recognizer is None

    # The retry succeeds, and a crowd arriving at once still only builds one.
    got = _race(4)
    assert stub_engine.builds == 1
    assert stub_engine.peak == 1
    assert all(item is got[0] for item in got)


def test_using_the_recognizer_needs_no_lock(stub_engine):
    """The fast path does not take the build lock, so reads never queue behind each other.

    Holding the lock for every call would serialize the service on a pointer read. The guard is on
    building; once built, callers go straight past it — asserted by taking the lock and then
    calling, which would deadlock if the fast path wanted it.
    """
    built = service_module.get_recognizer()
    with service_module._recognizer_lock:
        assert service_module.get_recognizer() is built
    assert stub_engine.builds == 1


#: Put first on the service's PYTHONPATH, so it runs before the service: the real engine, except
#: that building the recognizer writes a line and loads no models.
_STUB_ENGINE = """
import os
from nidocr import engine

class Counting(engine.MockRecognizer):
    def __init__(self, model_dir=None):
        super().__init__({})
        with open(os.environ["BUILDS_FILE"], "a", encoding="utf-8") as log:
            log.write("built\\n")

engine.PaddleRecognizer = Counting
"""


@pytest.mark.parametrize("preload", ["1", "0"])
def test_the_service_as_docker_starts_it_loads_the_models_once(tmp_path, preload):
    """`python -m nidocr.service`, the Dockerfile's CMD, in a process of its own.

    That command runs service.py as `__main__`, and pool.py imports it again as `nidocr.service`.
    Each copy used to keep its own recognizer behind its own lock: one built at start, a second on
    the first card, and Paddle on two threads of one process from then on. No test that imports the
    module can see that, so this one runs the command.
    """
    (tmp_path / "sitecustomize.py").write_text(_STUB_ENGINE, encoding="utf-8")
    builds = tmp_path / "builds.txt"
    builds.touch()
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    environment = {
        **os.environ,
        "PYTHONPATH": os.pathsep.join([str(tmp_path), str(ROOT / "src")]),
        "BUILDS_FILE": str(builds), "OCR_PORT": str(port), "OCR_PRELOAD": preload, "OCR_WORKERS": "0",
    }
    environment.pop("OCR_ACCESS_CODE", None)

    def ask(route: str, body: dict | None = None) -> tuple[int, dict]:
        request = urllib.request.Request(
            f"http://127.0.0.1:{port}{route}", None if body is None else json.dumps(body).encode(),
            {"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request, timeout=60) as answer:
            return answer.status, json.loads(answer.read())

    with (tmp_path / "service.log").open("w", encoding="utf-8") as log:
        service = subprocess.Popen(
            [sys.executable, "-m", "nidocr.service"], env=environment, stdout=log, stderr=log
        )
        try:
            deadline = time.monotonic() + 60
            while True:
                try:
                    _, health = ask("/health")
                    break
                except (urllib.error.URLError, ConnectionError):
                    assert service.poll() is None, (tmp_path / "service.log").read_text(encoding="utf-8")
                    assert time.monotonic() < deadline, "the service did not start"
                    time.sleep(0.1)
            assert health["recognizerLoaded"] is (preload == "1")

            card = base64.b64encode(
                (ROOT / "fixtures" / "synthetic" / "synthetic-000-front.jpg").read_bytes()
            ).decode("ascii")
            assert ask("/extract", {"frontImageBase64": card})[0] == 200  # through pool.py
            assert ask("/read", {"imageBase64": card})[0] == 200  # straight from the handler
            assert ask("/health")[1]["recognizerLoaded"] is True
        finally:
            service.terminate()
            service.wait(timeout=20)

    assert builds.read_text(encoding="utf-8").splitlines() == ["built"]
