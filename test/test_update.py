"""Run with: python -m unittest discover test"""

import io
import json
import subprocess
import sys
import tempfile
import threading
import unittest
import zipfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

APP = Path(__file__).resolve().parent.parent / "app"
sys.path.insert(0, str(APP))
import lock
import update

OLD = {
    "interface.json": b'{"command": ["app/python/python.exe", "-I", "app/main.py"]}',
    "app/main.py": b"print('old')\n",
    "app/page/gone.js": b"old",
    "remove-green.bat": b"old\r\n",
}
NEW = {
    "interface.json": OLD["interface.json"],
    "app/main.py": b"print('new')\n",
    "app/page/more/added.js": b"new",
    "remove-green.bat": b"new\r\n",
    "說明.txt": b"new",
}
MINE = {
    "characters.json": b"[1]",
    "settings.json": b"{}",
    "records/0123.json": b"record",
    "app/first-characters.json": b"[2]",
    "app/python/python.exe": b"python",
    "app/ffmpeg.exe": b"ffmpeg",
    "my notes.txt": b"notes",
}


def zipped(files):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("tool-main/", "")
        for name, content in files.items():
            archive.writestr(f"tool-main/{name}", content)
    return data.getvalue()


class UpdateTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.write({**OLD, **MINE, "app/installed.json": json.dumps(sorted(OLD)).encode()})
        self.answers = {update.CODE: zipped(NEW)}
        for target, name, value in (
            (update, "fetch", self.fetch),
            (lock, "LOCK", self.root / "app/in-use.lock"),
        ):
            patch = mock.patch.object(target, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def fetch(self, url):
        answer = self.answers.get(url)
        if answer is None:
            raise update.Offline
        return answer

    def write(self, files):
        for name, content in files.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)

    def has(self, expected):
        found = {
            path.relative_to(self.root).as_posix(): path.read_bytes()
            for path in self.root.rglob("*") if path.is_file()
        }
        for own in ("app/installed.json", "app/in-use.lock"):
            found.pop(own, None)
        self.assertEqual(found, expected)

    def test_replaces_the_code_and_nothing_else(self):
        self.assertEqual(update.update(self.root), "updated")
        self.has({**NEW, **MINE})
        self.assertEqual(update.update(self.root), "update_none")
        self.has({**NEW, **MINE})

    def test_first_update_deletes_nothing(self):
        (self.root / "app/installed.json").unlink()
        self.assertEqual(update.update(self.root), "updated")
        self.has({**OLD, **NEW, **MINE})

    def test_never_touches_private_files(self):
        listed = [*OLD, "records/0123.json", "../outside.txt", "Characters.JSON"]
        self.write({"app/installed.json": json.dumps(listed).encode()})
        bad = {name: b"bad" for name in (
            *MINE, "Records/new.json", "app/PYTHON/python.exe", "../outside.txt", "app/../../outside.txt",
            "/outside.txt", "app/a:b", ".gitignore", "test/test.py",
        ) if name != "my notes.txt"}
        self.answers[update.CODE] = zipped({**NEW, **bad})
        self.assertEqual(update.update(self.root), "updated")
        self.has({**NEW, **MINE})
        self.assertFalse((self.root.parent / "outside.txt").exists())

    def test_offline(self):
        self.answers.clear()
        self.assertEqual(update.update(self.root), "update_offline")
        self.has({**OLD, **MINE})

    def test_damaged_downloads(self):
        whole = zipped(NEW)
        for data in (
            whole[: len(whole) // 2], b"", b"<html>", zipped({}),
            zipped({**NEW, "app/main.py": b"def broken(:"}),
            zipped({name: content for name, content in NEW.items() if name != "app/main.py"}),
            whole.replace(b"tool-main/app/main.py", b"tool-main/app/main.px", 1),
        ):
            self.answers[update.CODE] = data
            with self.assertRaises(Exception):
                update.update(self.root)
            self.has({**OLD, **MINE})

    def test_failure_while_replacing(self):
        real = update.replace
        for failing in ("app/main.py", "app/page/more/added.js", "remove-green.bat"):
            def replace(source, target, failing=failing):
                if target == self.root / failing and "new" in source.parts:
                    raise PermissionError
                real(source, target)

            with mock.patch.object(update, "replace", replace), self.assertRaises(PermissionError):
                update.update(self.root)
            self.has({**OLD, **MINE})

    def test_cut_off_while_replacing(self):
        real = update.replace

        def replace(source, target):
            if target.name == "remove-green.bat":
                raise KeyboardInterrupt
            real(source, target)

        # As if the computer went off: nothing is brought back.
        with mock.patch.object(update, "replace", replace), mock.patch.object(update, "undo"):
            with self.assertRaises(KeyboardInterrupt):
                update.update(self.root)
        self.assertEqual((self.root / "app/main.py").read_bytes(), NEW["app/main.py"])
        answers, self.answers = self.answers, {}
        self.assertEqual(update.update(self.root), "update_offline")
        self.has({**OLD, **MINE})
        self.answers = answers
        self.assertEqual(update.update(self.root), "updated")
        self.has({**NEW, **MINE})

    def test_in_use(self):
        code = (
            f"import sys; sys.path.insert(0, {str(APP)!r}); import lock; from pathlib import Path\n"
            f"lock.LOCK = Path({str(lock.LOCK)!r}); lock.hold(); print('held', flush=True); input()"
        )
        programs = [
            subprocess.Popen([sys.executable, "-c", code], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
            for _ in range(2)
        ]
        for program in programs:
            program.stdout.readline()
        for program in programs:
            self.assertEqual(update.update(self.root), "update_in_use")
            self.has({**OLD, **MINE})
            program.kill()
            program.communicate()
        self.assertEqual(update.update(self.root), "updated")

    def test_trial_waits_for_its_pull_request(self):
        self.write({"app/trial.json": b'{"pull": 7}'})
        trial = {"app/trial.json": b'{"pull": 7}'}
        self.assertEqual(update.update(self.root), "update_offline")
        self.answers[update.PULL.format(number=7)] = b'{"state": "open"}'
        self.assertEqual(update.update(self.root), "update_trial")
        self.has({**OLD, **MINE, **trial})
        self.answers[update.PULL.format(number=7)] = b'{"state": "closed"}'
        self.assertEqual(update.update(self.root), "updated")
        self.has({**NEW, **MINE})

    def test_new_runtime(self):
        interface = json.dumps({**json.loads(OLD["interface.json"]), "runtime": 2}).encode()
        self.answers[update.CODE] = zipped({**NEW, "interface.json": interface})
        self.assertEqual(update.update(self.root), "update_needs_all")
        self.has({**OLD, **MINE})
        self.write({"app/python/runtime.txt": b"2\n"})
        self.assertEqual(update.update(self.root), "updated")

    def test_leaves_git_alone(self):
        (self.root / ".git").mkdir()
        self.assertEqual(update.update(self.root), "update_git")
        self.has({**OLD, **MINE})


class FetchTest(unittest.TestCase):
    def test_answers(self):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                self.send_response(500 if self.path == "/error" else 200)
                self.send_header("Content-Length", "10" if self.path == "/short" else "4")
                self.end_headers()
                self.wfile.write(b"data")

        server = HTTPServer(("127.0.0.1", 0), Handler)
        self.addCleanup(server.server_close)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        address = f"http://127.0.0.1:{server.server_port}"
        with mock.patch.dict("os.environ", {"no_proxy": "127.0.0.1"}):
            self.assertEqual(update.fetch(f"{address}/"), b"data")
            for bad in (f"{address}/error", f"{address}/short", "http://127.0.0.1:9/"):
                with self.assertRaises(update.Offline):
                    update.fetch(bad)


if __name__ == "__main__":
    unittest.main()
