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

import sys
import threading
import time
import types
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
