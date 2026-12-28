"""Replaces the code of this tool with the newest one on GitHub.

It runs before the tool starts and needs nothing but Python itself. Whatever goes wrong, the
version that is there stays usable.
"""

import http.client
import io
import json
import os
import shutil
import ssl
import sys
import time
import traceback
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lock
from texts import say, use_chosen_language

APP = Path(__file__).resolve().parent
ROOT = APP.parent
REPOSITORY = "Blex01000001/png-green-screen-tool"
CODE = f"https://codeload.github.com/{REPOSITORY}/zip/refs/heads/main"
PULL = f"https://api.github.com/repos/{REPOSITORY}/pulls/{{number}}"
# Python on Windows knows only the certificates that Windows has needed before.
CERTIFICATES = APP / "python/Lib/site-packages/pip/_vendor/certifi/cacert.pem"
TIMEOUT_SECONDS = 5
DOWNLOAD_SECONDS = 20
MAX_SIZE = 20_000_000

# The files that came with the last update. Only these are deleted when a new version has them no more.
INSTALLED = "app/installed.json"
# In a version for trying out a pull request: {"pull": 12}. It stays until that one is closed.
TRIAL = "app/trial.json"
# The changes of an update under way, with the files as they were before.
WORK = "app/update-work"
# Which Python, packages and FFmpeg the folder has. Without this file, it is the first one.
RUNTIME = "app/python/runtime.txt"
# Never replaced or deleted, whatever a new version holds. Folders include everything in them.
PRIVATE = (
    "characters.json", "settings.json", "records",
    "app/first-characters.json", "app/python", "app/ffmpeg.exe", "app/ffmpeg-license.txt",
    INSTALLED, TRIAL, WORK, "app/in-use.lock",
)


class Offline(Exception):
    """GitHub cannot be reached."""


# ---------- downloading ----------


def fetch(url):
    context = ssl.create_default_context()
    if CERTIFICATES.is_file():
        context.load_verify_locations(CERTIFICATES)
    request = urllib.request.Request(url, headers={"User-Agent": "green-screen-tool"})
    end = time.monotonic() + DOWNLOAD_SECONDS
    data = bytearray()
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS, context=context) as answer:
            while part := answer.read1(1 << 16):
                data += part
                if time.monotonic() > end or len(data) > MAX_SIZE:
                    raise Offline
            # A connection that breaks off early looks like the end.
            length = answer.headers.get("Content-Length")
            if length is not None and len(data) != int(length):
                raise Offline
    except (OSError, http.client.HTTPException) as error:
        raise Offline from error
    return bytes(data)


def is_safe(name):
    """Whether a file of an update may be written or deleted: inside the folder, and not private."""
    path = PurePosixPath(name)
    if not name or path.is_absolute() or ".." in path.parts or any(c in name for c in '\\:*?"<>|'):
        return False
    # Windows does not tell "Records" from "records".
    parts = PurePosixPath(name.lower()).parts
    return not any(parts[: len(PurePosixPath(kept).parts)] == PurePosixPath(kept).parts for kept in PRIVATE)


def is_used(name):
    """The repository also has files that only its developers need."""
    return not name.startswith(".") and ("/" not in name or name.startswith("app/"))


def read_code(data):
    """The files in the zip of GitHub, without the folder around them. Checks that they can work."""
    files = {}
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for entry in archive.infolist():
            name = entry.filename.partition("/")[2]
            if not entry.is_dir() and is_used(name) and is_safe(name):
                # Reading also compares the checksum.
                files[name] = archive.read(entry)
    for name, content in files.items():
        if name.endswith(".py"):
            compile(content, name, "exec")
    for name in json.loads(files["interface.json"])["command"]:
        if name.endswith(".py"):
            files[name]
    return files


# ---------- replacing ----------


def read_json(path):
    try:
        return json.loads(path.read_text("utf-8"))
    except (OSError, ValueError):
        return None


def replace(source, target):
    """In one step where possible, so that a file is never there only in part."""
    # Virus scanners can hold a file for a moment.
    for wait in (0.1, 0.3, 0.6):
        try:
            return os.replace(source, target)
        except PermissionError:
            time.sleep(wait)
    # The BAT that runs this may be open in a way that only allows writing to it.
    target.write_bytes(source.read_bytes())


def undo(root):
    """Brings the files back that an update has replaced, also one that was cut off earlier."""
    work = root / WORK
    changes = read_json(work / "changes.json")
    if changes is not None:
        for name, was_there in changes.items():
            if was_there:
                if (root / name).is_file() and (root / name).read_bytes() == (work / "old" / name).read_bytes():
                    continue
                copy = work / "undo"
                shutil.copy2(work / "old" / name, copy)
                replace(copy, root / name)
            else:
                (root / name).unlink(missing_ok=True)
    clear(work)


def clear(work):
    # Without the list, the rest means nothing.
    (work / "changes.json").unlink(missing_ok=True)
    shutil.rmtree(work, ignore_errors=True)


def install(root, files):
    """Returns whether anything was different."""
    before = read_json(root / INSTALLED)
    before = [name for name in before if isinstance(name, str)] if isinstance(before, list) else []
    kept = {name.lower() for name in files}
    gone = [
        name for name in before
        if name.lower() not in kept and is_safe(name) and (root / name).is_file()
    ]
    new = [
        name for name, content in files.items()
        if not (root / name).is_file() or (root / name).read_bytes() != content
    ]
    work = root / WORK
    if new or gone:
        clear(work)
        for name in new:
            path = work / "new" / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(files[name])
        changes = {name: (root / name).is_file() for name in (*new, *gone)}
        for name, was_there in changes.items():
            if was_there:
                path = work / "old" / name
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(root / name, path)
        partial = work / "changes.part"
        partial.write_text(json.dumps(changes), "utf-8")
        partial.replace(work / "changes.json")
        try:
            for name in new:
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                replace(work / "new" / name, root / name)
            for name in gone:
                (root / name).unlink()
        except BaseException:
            undo(root)
            raise
        clear(work)
    if set(before) != set(files):
        (root / INSTALLED).write_text(json.dumps(sorted(files), ensure_ascii=False), "utf-8")
    return bool(new or gone)


# ---------- deciding ----------


def runtime_of(root):
    try:
        return int((root / RUNTIME).read_text("ascii"))
    except (OSError, ValueError):
        return 1


def is_trial(root):
    """Whether the folder has a version whose pull request is still open."""
    trial = read_json(root / TRIAL)
    if not isinstance(trial, dict) or type(trial.get("pull")) is not int:
        return False
    return json.loads(fetch(PULL.format(number=trial["pull"])))["state"] == "open"


def update(root):
    """Returns the outcome, which is also the name of its text."""
    if (root / ".git").exists():
        return "update_git"
    with lock.Update() as is_free:
        if not is_free:
            return "update_in_use"
        undo(root)
        try:
            if is_trial(root):
                return "update_trial"
            data = fetch(CODE)
        except Offline:
            return "update_offline"
        files = read_code(data)
        if json.loads(files["interface.json"]).get("runtime", 1) > runtime_of(root):
            return "update_needs_all"
        is_new = install(root, files)
        (root / TRIAL).unlink(missing_ok=True)
        return "updated" if is_new else "update_none"


def main():
    is_program = sys.argv[1:] == ["--events"]
    use_chosen_language()
    if not is_program:
        print(say("update_checking"), flush=True)
    try:
        outcome = update(ROOT)
    except Exception:
        # The tool opens anyway, with the version that is there.
        traceback.print_exc()
        outcome = "update_failed"
    if is_program:
        print(json.dumps({"event": outcome.removeprefix("update_").replace("_", "-")}))
    else:
        print(f"{say(outcome)}\n", flush=True)


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(errors="replace")
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(1)
