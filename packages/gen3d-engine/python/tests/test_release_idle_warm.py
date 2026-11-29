"""The app can ask the engine to let an IDLE warm worker go — never a busy one.

A chat building game assets runs text -> picture -> 3D per asset; the picture
waits for memory behind the previous asset's warm TRELLIS worker unless the
engine drops it (MEASURED 2026-11-29: 10 minutes for one picture). A worker
that is mid-job must never be killed by that request.

Run: python tests/run.py   (from packages/gen3d-engine/python)
"""

from __future__ import annotations

import sys
import threading
from pathlib import Path
from unittest.mock import MagicMock

ENGINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ENGINE))

from engine.jobs import JobManager  # noqa: E402


def _manager_with(busy: bool | None):
    m = JobManager.__new__(JobManager)  # bypass __init__: no cache dir, no reaper thread
    m._warm_lock = threading.Lock()
    if busy is None:
        m._warm = None
    else:
        m._warm = MagicMock()
        m._warm.busy = busy
    return m


def test_an_idle_warm_worker_is_released():
    m = _manager_with(busy=False)
    warm = m._warm
    assert m.release_idle_warm("room") is True
    warm.kill.assert_called_once()
    assert m._warm is None


def test_a_busy_warm_worker_is_left_alone():
    m = _manager_with(busy=True)
    warm = m._warm
    assert m.release_idle_warm("room") is False
    warm.kill.assert_not_called()
    assert m._warm is warm


def test_no_warm_worker_is_a_no():
    m = _manager_with(busy=None)
    assert m.release_idle_warm("room") is False
