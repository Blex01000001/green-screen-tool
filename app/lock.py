"""Keeps the files of the tool from being replaced while they are in use.

Each running program holds one place of a lock file, and an update needs all of them. The system
frees them when a program ends, however it ends.
"""

import os
import time
from pathlib import Path

LOCK = Path(__file__).resolve().parent / "in-use.lock"
# The first place is for updates only, so that they can tell each other from the programs.
UPDATE = 0
PROGRAMS = range(1, 64)

if os.name == "nt":
    import msvcrt

    def _take(file, place):
        os.lseek(file, place, os.SEEK_SET)
        msvcrt.locking(file, msvcrt.LK_NBLCK, 1)

else:
    import fcntl

    def _take(file, place):
        fcntl.lockf(file, fcntl.LOCK_EX | fcntl.LOCK_NB, 1, place)


def _try(file, place):
    try:
        _take(file, place)
        return True
    except OSError:
        return False


def _open():
    return os.open(LOCK, os.O_RDWR | os.O_CREAT, 0o644)


def _until(condition, seconds):
    end = time.monotonic() + seconds
    while not condition():
        if time.monotonic() > end:
            return False
        time.sleep(0.1)
    return True


def hold(seconds=30):
    """Marks the tool as in use until this program ends. Waits for an update that is under way."""
    try:
        file = _open()
    except OSError:
        # Nothing can be updated either in a folder that cannot be written to.
        return
    _until(lambda: any(_try(file, place) for place in PROGRAMS), seconds)


class Update:
    """For `with`. Tells whether the files can be replaced now."""

    def __init__(self, seconds=30):
        self.seconds = seconds

    def __enter__(self):
        self.file = _open()
        # Another update may be under way.
        return _until(lambda: _try(self.file, UPDATE), self.seconds) and all(
            _try(self.file, place) for place in PROGRAMS
        )

    def __exit__(self, *_):
        os.close(self.file)
