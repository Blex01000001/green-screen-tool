"""A page in the browser that joins folders of PNG files into one video.

The page keeps the files. It sends the chosen ones only when they are needed, and only to this
program, which listens on this computer alone.
"""

import signal

if __name__ == "__main__":
    # Ctrl+C just ends the program while it loads.
    signal.signal(signal.SIGINT, signal.SIG_DFL)

import hashlib
import http.client
import io
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import webbrowser
from collections import OrderedDict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

import fade
import keyer
import lock
from main import QUIET, Problem, new_pool, read_color, read_look, read_patches, workers, writer
from texts import language, save_language, say, use_chosen_language, use_language

PAGE = Path(__file__).resolve().parent / "page"
FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.css": ("index.css", "text/css; charset=utf-8"),
    "/icon.svg": ("icon.svg", "image/svg+xml"),
    **{
        f"/{name}": (name, "text/javascript; charset=utf-8")
        for name in (
            "index.js", "fades.js", "folders.js", "look.js", "patches.js", "preview.js", "records.js", "server.js",
            "sources.js", "texts.js", "timeline.js", "wheel.js",
        )
    },
}
KINDS = {".mp4": "video/mp4", ".webm": "video/webm"}
MAX_RATE = 60
# What was chosen for each video. A new version of the tool does not cover this folder.
RECORDS = Path(__file__).resolve().parent.parent / "records"
# The browser remembers the folders of a page only as long as its address stays the same. Windows
# can keep a port for itself, so there are others, always tried in this order.
PORTS = (47615, 38615, 28615, 18615)
# The key of the record inside the comment of a video, where other programs may write as well.
RECORD_KEY = "png-video-editor"
# Finished videos wait here for the browser to save them.
FINISHED = Path(tempfile.gettempdir()) / "green-screen-tool"
KEPT_SECONDS = 24 * 60 * 60


class Cancelled(Exception):
    """The person cancelled, or closed the page."""


# ---------- what the page sends ----------


class Body:
    """A line of JSON, followed by the PNG files that it lists."""

    def __init__(self, stream, length):
        self.stream = stream
        self.left = length

    def read(self, size):
        if size > self.left:
            raise Problem(say("incomplete"))
        data = self.stream.read(size)
        self.left -= len(data)
        if len(data) < size:
            raise Cancelled
        return data

    def request(self):
        line = self.stream.readline(self.left)
        self.left -= len(line)
        if not line.endswith(b"\n"):
            # the page was closed or loaded again
            raise Cancelled
        return json.loads(line)

    def picture(self, listed):
        return decoded(self.read(int(listed["size"])), listed["name"])

    def skip(self):
        """A browser shows an answer only after it has sent everything."""
        while self.left > 0:
            data = self.stream.read(min(self.left, 1 << 20))
            if not data:
                break
            self.left -= len(data)


def decoded(data, name):
    try:
        with Image.open(io.BytesIO(data), formats=["PNG"]) as picture:
            return np.asarray(picture.convert("RGB"))
    except (OSError, ValueError, SyntaxError) as error:
        raise Problem(say("picture_damaged", name=name)) from error


# ---------- work ----------


def even(frame):
    """Videos need an even width and height, so an odd last row or column is left out."""
    h, w = frame.shape[:2]
    return frame[: h // 2 * 2, : w // 2 * 2]


def is_green(background, share):
    return bool(keyer.greenness(background) >= 90 and share >= 0.6)


def green_of(frame, clip):
    background, share = keyer.background_of(frame)
    if not is_green(background, share):
        raise Problem(say("folder_not_green", folder=clip))
    return background


def cut_out(frame, background, look, behind=()):
    """The whole frame without its background, in its own size, and how see-through it is inside.

    `behind` has what fades in or out in this frame: each thing, and the finished picture of it.
    """
    shares = []
    for thing, _ in behind:
        frame, share = fade.without(frame, thing)
        shares.append(share)
    h, w = frame.shape[:2]
    picture, _, faint = keyer.cut_out(frame, background, (0, 0, w, h), (w, h), look)
    for (_, finished), share in zip(behind, shares):
        picture = fade.put_behind(picture, finished, share)
    return picture, faint


class Things:
    """Finds what fades in or out. It takes some seconds, so the last ones are kept."""

    KEPT = 4

    def __init__(self):
        self.found = OrderedDict()
        self.lock = threading.Lock()

    def read(self, body, listed, patches):
        """Finds the thing in the pictures that follow, which come in the order of the list."""
        before, fading, solid = [listed["before"]], listed["fading"], listed["solid"]
        pictures = [(each, body.read(int(each["size"]))) for each in (*before, *fading, *solid)]
        digest = hashlib.sha256(repr((len(fading), len(solid), patches)).encode())
        for each, data in pictures:
            digest.update(repr((each["number"], len(data))).encode())
            digest.update(data)
        key = digest.digest()
        # While the page waits for one, it may already ask for the same one again.
        with self.lock:
            if key not in self.found:
                self.found[key] = self._find(pictures, len(fading), patches)
            self.found.move_to_end(key)
            while len(self.found) > self.KEPT:
                self.found.popitem(last=False)
            return self.found[key]

    def _find(self, pictures, fading, patches):
        frames, background = [], None
        for each, data in pictures:
            frame = decoded(data, each["name"])
            if background is None:
                background = green_of(frame, each["name"])
            frame = even(keyer.covered(frame, patches, int(each["number"]), background))
            if frames and frame.shape != frames[0].shape:
                raise Problem(say("nothing_fades"))
            frames.append(frame)
        thing = fade.find(frames[0], frames[1 : fading + 1], frames[fading + 1 :], background)
        if thing is None:
            raise Problem(say("nothing_fades"))
        return thing


things = Things()


def with_finished(thing, look):
    return thing, cut_out(thing.solid, thing.background, look)[0]


def mp4_writer(path, size, rate):
    return subprocess.Popen(
        [*QUIET, "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{size[0]}x{size[1]}",
         "-framerate", rate, "-i", "-", "-an",
         "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
         "-c:v", "libx264", "-crf", "16", "-preset", "medium",
         "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
         "-color_range", "tv", "-movflags", "+faststart", "-f", "mp4", str(path)],
        stdin=subprocess.PIPE,
    )


def write_record(path, kind, record):
    """Puts the record into the comment of a finished video. The pictures stay as they are."""
    # Escapes keep it readable for every program, whatever text encoding that expects.
    text = json.dumps({RECORD_KEY: 1, "record": record})
    for special in "\\=;#":
        text = text.replace(special, f"\\{special}")
    tags, partial = path.with_suffix(".tags"), path.with_suffix(".tagged")
    try:
        # A file, because a command must not be this long on Windows.
        tags.write_text(f";FFMETADATA1\ncomment={text}\n", "ascii")
        done = subprocess.run(
            [*QUIET, "-y", "-i", str(path), "-f", "ffmetadata", "-i", str(tags), "-map", "0",
             "-map_metadata", "1", "-map_metadata:s:v", "0:s:v", "-c", "copy",
             *(["-movflags", "+faststart"] if kind == "mp4" else []), "-f", kind, str(partial)],
            stdin=subprocess.DEVNULL,
        )
        if done.returncode:
            raise Problem(say("save_failed"))
        partial.replace(path)
    finally:
        tags.unlink(missing_ok=True)
        partial.unlink(missing_ok=True)


class Export:
    """Makes one video at a time."""

    def __init__(self, pool, ahead):
        self.pool = pool
        self.ahead = ahead
        self.busy = threading.Lock()
        self.cancelled = threading.Event()
        self.count = 0

    def run(self, body):
        if not self.busy.acquire(blocking=False):
            raise Problem(say("busy"))
        try:
            self.cancelled.clear()
            self.count = 0
            return self._make(body)
        finally:
            self.busy.release()

    def _frames(self, body, clips, is_keyed, patches):
        """All pictures in order, with their numbers and, when needed, the background of the folder."""
        first, number = None, 0
        for clip in clips:
            background = None
            for listed in clip["pictures"]:
                if self.cancelled.is_set():
                    raise Cancelled
                frame = body.picture(listed)
                h, w = frame.shape[:2]
                first = first or (w, h)
                if (w, h) != first:
                    raise Problem(say(
                        "other_size_in", folder=clip["name"], name=listed["name"], size=f"{w}x{h}",
                        first_size=f"{first[0]}x{first[1]}",
                    ))
                if is_keyed and background is None:
                    background = green_of(frame, clip["name"])
                elif patches and background is None:
                    background, _ = keyer.background_of(frame)
                number += 1
                yield number, even(keyer.covered(frame, patches, number, background)), background

    def _cut(self, frames, look, fades):
        """Cuts out several frames at once, with only a few in memory."""
        waiting = deque()
        for number, frame, background in frames:
            behind = [found for first, last, found in fades if first < number < last]
            waiting.append(self.pool.apply_async(cut_out, (frame, background, look, behind)))
            if len(waiting) >= self.ahead:
                yield waiting.popleft().get()
        while waiting:
            yield waiting.popleft().get()

    def _make(self, body):
        request = body.request()
        kind, rate, clips = request["kind"], int(request["rate"]), request["clips"]
        if f".{kind}" not in KINDS or not 1 <= rate <= MAX_RATE:
            raise ValueError("unknown kind or rate")
        is_keyed = kind == "webm"
        patches = read_patches(request)
        frames = self._frames(body, clips, is_keyed, patches)
        if is_keyed:
            look = read_look(request["look"])
            # Their pictures come first, because the solid ones are needed before their turn.
            fades = [
                (int(each["first"]), int(each["last"]), with_finished(things.read(body, each, patches), look))
                for each in request.get("fades", ())
            ]
            pictures = self._cut(frames, look, fades)
        else:
            pictures = ((frame, 0.0) for _, frame, _ in frames)

        name = f"{secrets.token_hex(16)}.{kind}"
        try:
            FINISHED.mkdir(exist_ok=True)
        except OSError as error:
            raise Problem(say("save_failed")) from error
        result, partial = FINISHED / name, FINISHED / f"{name}.part"
        out, faint = None, []
        try:
            for picture, share in pictures:
                if out is None:
                    size = (picture.shape[1], picture.shape[0])
                    out = (writer if is_keyed else mp4_writer)(partial, size, f"{rate}/1")
                try:
                    out.stdin.write(picture.tobytes())
                except OSError as error:
                    raise Problem(say("save_failed")) from error
                faint.append(share)
                self.count += 1
            if out is None:
                raise Problem(say("no_pictures"))
            try:
                out.stdin.close()
                if out.wait():
                    raise Problem(say("save_failed"))
                if request.get("record"):
                    write_record(partial, kind, request["record"])
                partial.replace(result)
            except OSError as error:
                raise Problem(say("save_failed")) from error
        finally:
            if out is not None and out.poll() is None:
                out.kill()
                out.wait()
            partial.unlink(missing_ok=True)
        warnings = []
        if np.mean(faint) > 0.01:
            warnings.append(say("greenish_picture"))
        return {"url": f"/finished/{name}", "frames": self.count, "warnings": warnings}


def preview(body):
    """One finished frame as PNG. The first picture of its folder gives the background.

    With "keyed": false, only the patches are applied. "fades" lists what fades in or out in this
    frame. The pictures of it follow, and "allPatches" are for those.
    """
    request = body.request()
    first, wanted = (body.picture(listed) for listed in request["pictures"])
    is_keyed = request.get("keyed") is not False
    background = green_of(first, request["name"]) if is_keyed else keyer.background_of(first)[0]
    wanted = even(keyer.covered(wanted, read_patches(request), 1, background))
    if is_keyed:
        look, fades = read_look(request["look"]), request.get("fades")
        behind = []
        if fades:
            patches = read_patches({"patches": request["allPatches"]})
            behind = [with_finished(things.read(body, each, patches), look) for each in fades]
        picture, _ = cut_out(wanted, background, look, behind)
    else:
        picture = wanted
    data = io.BytesIO()
    Image.fromarray(picture).save(data, "PNG", compress_level=1)
    return data.getvalue()


def follow(body):
    """Finds the small area at a place of the first picture, and the same one in the others.

    Of the others, "after" pictures follow the first one, and the rest come before it, the
    nearest one first. The answer has a place inside the area for each picture where it was
    found, with the position of the picture in the request.
    """
    request = body.request()
    listed, after = request["pictures"], int(request["after"])
    x, y, tolerance = (float(request[name]) for name in ("x", "y", "tolerance"))
    frame = body.picture(listed[0])
    target = read_color(request["target"])
    if target is None:
        target = tuple(int(v) for v in frame[keyer.pixel_at(frame, x, y)])
    found = keyer.spot_at(frame, x, y, target, tolerance)
    if not found:
        return {"points": [], "target": target, "large": found is False}
    points = [[0, *keyer.point_in(found, frame.shape)]]

    for numbers in (range(1, after + 1), range(after + 1, len(listed))):
        spot = found
        for number in numbers:
            if spot is None:
                # lost before, but the other direction comes after this
                body.read(int(listed[number]["size"]))
                continue
            other = body.picture(listed[number])
            spot = keyer.next_spot(other, spot, target, tolerance) if other.shape == frame.shape else None
            if spot is not None:
                points.append([number, *keyer.point_in(spot, other.shape)])
    return {"points": points, "target": target, "large": False}


# ---------- records ----------


def record_path(request):
    if not re.fullmatch(r"[0-9a-f]{32}", str(request["id"])):
        raise ValueError("not a record")
    return RECORDS / f"{request['id']}.json"


def save_record(request):
    path = record_path(request)
    partial = path.with_suffix(".part")
    try:
        RECORDS.mkdir(exist_ok=True)
        partial.write_text(json.dumps({**request, "saved": time.time()}, ensure_ascii=False), "utf-8")
        partial.replace(path)
    except OSError as error:
        raise Problem(say("record_not_saved")) from error
    return {}


def open_record(request):
    try:
        return {"record": json.loads(record_path(request).read_text("utf-8"))}
    except (OSError, ValueError) as error:
        raise Problem(say("record_unreadable")) from error


def delete_record(request):
    try:
        record_path(request).unlink(missing_ok=True)
    except OSError as error:
        raise Problem(say("record_not_deleted")) from error
    return {}


def checked_record(record):
    """The record of a video, which anyone may have written, or an error when it cannot be used."""

    def numbers(values):
        if not all(type(value) in (int, float) and np.isfinite(value) for value in values):
            raise ValueError("not a number")

    clips = record["clips"]
    if not clips or not all(isinstance(record[key], str) for key in ("name", "fileName")):
        raise ValueError("no folders or names")
    numbers([record["rate"]])
    for clip in clips:
        numbers([clip["first"], clip["last"], clip["every"]])
        if not all(isinstance(text, str) for text in (clip["id"], clip["name"], *clip["files"])):
            raise ValueError("not a name")
    read_look(record["look"])
    for each in record.get("fades", ()):
        if type(each["out"]) is not bool:
            raise ValueError("neither in nor out")
        for end in (each["start"], each["end"]):
            if end is not None:
                numbers([end["number"]])
                clips[end["clip"]]
    for patch in record["patches"]:
        if patch["color"] is not None:
            numbers(patch["color"])
            read_color(patch["color"])
        if patch["shape"] == "spot":
            numbers([patch["tolerance"], *patch["target"]])
            read_color(patch["target"])
            for clip, number, x, y in patch["points"]:
                numbers([number, x, y])
                clips[clip]
        elif patch["shape"] == "brush":
            for stroke in patch["strokes"]:
                numbers([stroke["number"], stroke["size"], *stroke["points"][0]])
                clips[stroke["clip"]]
                for x, y in stroke["points"]:
                    numbers([x, y])
        elif patch["shape"] in ("rectangle", "ellipse"):
            numbers([patch[key] for key in ("x", "y", "width", "height")])
            for span in patch["spans"] or []:
                numbers([span["first"], span["last"]])
                clips[span["clip"]]
        else:
            raise ValueError("unknown shape")
    return record


def record_in(body):
    """The record inside a video, which follows the line of JSON."""
    body.request()
    FINISHED.mkdir(exist_ok=True)
    path = FINISHED / f"{secrets.token_hex(16)}.read"
    try:
        with path.open("wb") as file:
            while body.left > 0:
                file.write(body.read(min(body.left, 1 << 20)))
        done = subprocess.run(
            [*QUIET, "-i", str(path), "-f", "ffmetadata", "-"],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        )
    except OSError as error:
        raise Problem(say("opened_video_unreadable")) from error
    finally:
        path.unlink(missing_ok=True)
    text = done.stdout.decode("utf-8", "replace")
    found = re.search(r"^comment=((?:[^\\\n]|\\.)*)", text, re.MULTILINE | re.IGNORECASE | re.DOTALL)
    try:
        comment = json.loads(re.sub(r"\\(.)", r"\1", found[1], flags=re.DOTALL))
        comment[RECORD_KEY]
        return {"record": checked_record(comment["record"])}
    except (Problem, ValueError, KeyError, IndexError, TypeError, AttributeError) as error:
        raise Problem(say("no_record")) from error


def list_records(_):
    """What the list shows of each record, the last one that was changed first."""
    found = []
    for path in RECORDS.glob("*.json"):
        try:
            record = json.loads(path.read_text("utf-8"))
            found.append({
                "id": record["id"],
                "name": str(record["name"]),
                "saved": float(record["saved"]),
                "folders": [str(clip["name"]) for clip in record["clips"]],
                "count": int(record["count"]),
                "seconds": float(record["seconds"]),
            })
        except (OSError, ValueError, KeyError, TypeError):
            # one broken file must not hide the others
            traceback.print_exc()
    return {"records": sorted(found, key=lambda record: -record["saved"])}


def change_language(request):
    use_language(request["language"])
    try:
        save_language()
    except OSError as error:
        raise Problem(say("language_not_saved")) from error
    return {}


# What else the page can ask for with a line of JSON.
WORK = {
    "/language": change_language,
    "/records": list_records,
    "/records/save": save_record,
    "/records/open": open_record,
    "/records/delete": delete_record,
}


def remove_old_videos():
    for path in FINISHED.glob("*"):
        try:
            if time.time() - path.stat().st_mtime > KEPT_SECONDS:
                path.unlink()
        except OSError:
            # still being saved, or gone already
            continue


# ---------- the server ----------


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_):
        """The window shows only what the person needs."""

    def _is_ours(self):
        """Other websites must not reach this program through the browser."""
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def _start(self, status, kind, length):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        self.end_headers()

    def _send(self, status, kind, data):
        self._start(status, kind, len(data))
        self.wfile.write(data)

    def _json(self, status, value):
        self._send(status, "application/json", json.dumps(value).encode("ascii"))

    def do_GET(self):
        if not self._is_ours():
            return self._json(403, {})
        if self.path == "/progress":
            return self._json(200, {"count": self.server.export.count})
        if self.path in FILES:
            name, kind = FILES[self.path]
            data = (PAGE / name).read_bytes().replace(b"{{token}}", self.server.token.encode())
            data = data.replace(b"{{language}}", language().encode())
            return self._send(200, kind, data)
        if self.path.startswith("/finished/"):
            return self._finished(self.path.removeprefix("/finished/"))
        return self._json(404, {})

    def _finished(self, name):
        # only names that are there, so that no other folder can be reached
        path = next((p for p in FINISHED.glob("*") if p.name == name and p.suffix in KINDS), None)
        if path is None:
            return self._json(404, {})
        with path.open("rb") as file:
            self._start(200, KINDS[path.suffix], path.stat().st_size)
            while data := file.read(1 << 20):
                self.wfile.write(data)

    def do_POST(self):
        if not self._is_ours() or self.headers.get("X-Token") != self.server.token:
            self.close_connection = True
            return self._json(403, {})
        body = Body(self.rfile, int(self.headers.get("Content-Length", 0)))
        try:
            status, kind, data = self._answer(body)
            body.skip()
            self._send(status, kind, data)
        except ConnectionError:
            # the page is gone
            self.close_connection = True

    def _answer(self, body):
        status = 200
        try:
            if self.path == "/preview":
                return status, "image/png", preview(body)
            if self.path == "/green":
                picture = body.picture(body.request()["picture"])
                background, share = keyer.background_of(picture)
                value = {
                    "green": is_green(background, share),
                    "color": [int(v) for v in background.round()],
                }
            elif self.path == "/follow":
                value = follow(body)
            elif self.path == "/export":
                value = self.server.export.run(body)
            elif self.path == "/records/read":
                value = record_in(body)
            elif self.path in WORK:
                value = WORK[self.path](body.request())
            elif self.path == "/cancel":
                self.server.export.cancelled.set()
                value = {}
            else:
                status, value = 404, {}
        except Problem as problem:
            status, value = 400, {"problem": str(problem)}
        except Cancelled:
            status, value = 400, {"cancelled": True}
        except ConnectionError:
            raise
        except Exception:
            traceback.print_exc()
            status, value = 500, {"problem": say("crashed_on_page")}
        return status, "application/json", json.dumps(value).encode("ascii")


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows, this would let two programs use the same port.
    allow_reuse_address = os.name != "nt"

    def handle_error(self, request, client_address):
        # The browser may leave at any time.
        if not isinstance(sys.exception(), ConnectionError):
            super().handle_error(request, client_address)


def new_server():
    was_open = False
    for port in PORTS:
        try:
            server = Server(("127.0.0.1", port), Handler)
            break
        except OSError:
            was_open = was_open or is_open(port)
    else:
        server = Server(("127.0.0.1", 0), Handler)
    if was_open:
        print(f"{say('already_open')}\n")
    return server


def is_open(port):
    """Whether this program is already running at this port."""
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=1)
    try:
        connection.request("GET", "/")
        return b"<title>PNG Video Editor</title>" in connection.getresponse().read()
    except (OSError, http.client.HTTPException):
        return False
    finally:
        connection.close()


def main():
    print("PNG Video Editor\n", flush=True)
    remove_old_videos()
    count = workers()
    with new_pool(count) as pool:
        server = new_server()
        server.token = secrets.token_hex(16)
        server.export = Export(pool, count * 2)
        address = f"http://127.0.0.1:{server.server_port}/"
        print(f"{say('page_open', address=address)}\n")
        print(say("keep_window"), flush=True)
        webbrowser.open(address)
        server.serve_forever()


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(errors="replace")
    signal.signal(signal.SIGINT, signal.default_int_handler)
    lock.hold()
    use_chosen_language()
    try:
        main()
    except KeyboardInterrupt:
        print(f"\n{say('ended')}")
    except Exception:
        traceback.print_exc()
        print(f"\n{say('crashed')}")
        sys.exit(1)
