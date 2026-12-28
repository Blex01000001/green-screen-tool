"""Turns green-screen videos into transparent VP9 WebM files, entirely on this computer."""

import argparse
import ctypes
import json
import multiprocessing as mp
import os
import re
import signal
import subprocess
import sys
import threading
import time
import traceback
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image

import keyer
import lock
from texts import LANGUAGES, say, use_chosen_language, use_language

APP = Path(__file__).resolve().parent
CHARACTERS = APP.parent / "characters.json"
# Used until the first save. Kept apart, so a newer version never covers what was measured here.
FIRST_CHARACTERS = APP / "first-characters.json"
FFMPEG = os.environ.get("KEYER_FFMPEG") or str(APP / "ffmpeg.exe")
# The longer side of a finished video, in pixels. Smaller ones are not enlarged.
MAX_SIDE = 1024
VIDEOS = {".mp4", ".webm", ".mov", ".mkv", ".avi", ".m4v"}
QUIET = [FFMPEG, "-hide_banner", "-loglevel", "error", "-nostdin"]


class Problem(Exception):
    """Something the person can fix. The text is shown as it is."""


# ---------- telling what happens ----------


class Console:
    """For a person who dropped videos on the BAT."""

    def progress(self, stage, count, total):
        text = say("measuring" if stage == "measure" else "converting", frame=count)
        print(f"\r  {text}            ", end="", flush=True)

    def warning(self, text):
        print(f"  {say('warning', text=text)}")

    def done(self, path, count, seconds):
        print(f"\r  {say('done', frames=count, seconds=round(seconds))}            ")
        print(f"  {say('file', path=path)}")


class Events:
    """For a program that runs this tool: one JSON object per line."""

    def send(self, event, **fields):
        # When the program is gone this fails, which ends the work.
        print(json.dumps({"event": event, **fields}), flush=True)

    def progress(self, stage, count, total):
        self.send("progress", stage=stage, frame=count, total=total)

    def warning(self, text):
        self.send("warning", text=text)

    def done(self, path, count, seconds):
        self.send("done", output=str(path), frames=count)


# ---------- reading pictures ----------


class Pictures:
    """PNG files that make up a video, named in a JSON file. See interface.md."""

    def __init__(self, path):
        try:
            listed = json.loads(path.read_text("utf-8"))
            self.files = [Path(file) for file in listed["pictures"]]
            self.rate = f"{int(listed['rate'])}/1"
        except (OSError, ValueError, KeyError, TypeError) as error:
            raise Problem(say("list_unreadable")) from error
        if not self.files:
            raise Problem(say("no_pictures"))
        self.total = len(self.files)
        self.height, self.width = self._read(self.files[0]).shape[:2]

    def _read(self, file):
        try:
            with Image.open(file) as picture:
                return np.asarray(picture.convert("RGB"))
        except (OSError, ValueError, SyntaxError) as error:
            raise Problem(say("picture_gone", name=file.name)) from error

    def frames(self):
        for file in self.files:
            frame = self._read(file)
            h, w = frame.shape[:2]
            if (w, h) != (self.width, self.height):
                raise Problem(say(
                    "other_size", name=file.name, size=f"{w}x{h}",
                    first=self.files[0].name, first_size=f"{self.width}x{self.height}",
                ))
            yield frame

    def first(self):
        return self._read(self.files[0])

    def span(self, first, last):
        for file in self.files[first - 1 : last]:
            yield self._read(file)

    def frame(self, number):
        return self._read(self.files[min(number, self.total) - 1])


# ---------- reading and writing videos ----------


class Video:
    def __init__(self, path):
        self.path = path
        self.width, self.height, self.rate = probe(path)
        self.total = length(path, self.rate)

    def frames(self, only=()):
        return frames(self.path, self.width, self.height, self.rate, only)

    def first(self):
        return next(iter([*self.frames(("-frames:v", "1"))]), None)

    def span(self, first, last):
        """The frames from first to last, counted from 1."""
        num, den = map(int, self.rate.split("/"))
        # half a frame early, so that rounding does not skip one
        start = ("-ss", f"{(first - 1.5) * den / num:.4f}") if first > 1 else ()
        only = ("-frames:v", str(last - first + 1))
        yield from frames(self.path, self.width, self.height, self.rate, only, start)

    def frame(self, number):
        """One frame, counted from 1, or an earlier one when the video is shorter than it says."""
        num, den = map(int, self.rate.split("/"))
        number = min(number, self.total or number)
        while number > 1:
            # half a frame early, so that rounding does not skip it
            start = ("-ss", f"{(number - 1.5) * den / num:.4f}")
            found = [*frames(self.path, self.width, self.height, self.rate, ("-frames:v", "1"), start)]
            if found:
                return found[0]
            number -= max(1, number // 20)
        return self.first()


def probe(path):
    """Width, height and frame rate, read from the header of a one-frame y4m."""
    run = subprocess.run(
        [*QUIET, "-i", str(path), "-map", "0:v:0", "-frames:v", "1", "-pix_fmt", "yuv420p",
         "-f", "yuv4mpegpipe", "-"],
        stdin=subprocess.DEVNULL, capture_output=True,
    )
    head = run.stdout[:200].split(b"\n")[0].decode("ascii", "replace")
    found = re.match(r"YUV4MPEG2 W(\d+) H(\d+) F(\d+):(\d+)", head)
    if not found:
        raise Problem(say("video_unreadable"))
    w, h, num, den = map(int, found.groups())
    return w, h, f"{num}/{den}"


def length(path, rate):
    """About how many frames the video has, or None when it does not say."""
    run = subprocess.run(
        [FFMPEG, "-hide_banner", "-nostdin", "-i", str(path)],
        stdin=subprocess.DEVNULL, capture_output=True,
    )
    found = re.search(rb"Duration: (\d+):(\d+):(\d+\.\d+)", run.stderr)
    if not found:
        return None
    hours, minutes, seconds = map(float, found.groups())
    num, den = map(int, rate.split("/"))
    return max(1, round((hours * 3600 + minutes * 60 + seconds) * num / den))


def frames(path, w, h, rate, only, start=()):
    reader = subprocess.Popen(
        [*QUIET, *start, "-i", str(path), "-map", "0:v:0", "-r", rate, *only, "-pix_fmt", "rgb24",
         "-f", "rawvideo", "-"],
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
    )
    size = w * h * 3
    try:
        while len(data := reader.stdout.read(size)) == size:
            yield np.frombuffer(data, np.uint8).reshape(h, w, 3)
    finally:
        # it is still running when not all of its frames were needed
        reader.kill()
        reader.stdout.close()
        reader.wait()


def writer(path, size, rate):
    return subprocess.Popen(
        [*QUIET, "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{size[0]}x{size[1]}",
         "-framerate", rate, "-i", "-", "-an", "-map_metadata", "-1",
         "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuva420p",
         "-c:v", "libvpx-vp9", "-crf", "18", "-b:v", "0", "-auto-alt-ref", "0", "-row-mt", "1",
         "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
         "-color_range", "tv", "-metadata:s:v:0", "alpha_mode=1", "-f", "webm", str(path)],
        stdin=subprocess.PIPE,
    )


# ---------- work done in the helper processes ----------


def _bounds(job):
    return keyer.bounds(*job)


def _cut(job):
    return keyer.cut_out(*job)


def in_order(pool, work, jobs, ahead):
    """pool.imap, but with only a few frames in memory at a time."""
    room = threading.Semaphore(ahead)

    def paced():
        for job in jobs:
            room.acquire()
            yield job

    for result in pool.imap(work, paced()):
        room.release()
        yield result


# ---------- characters ----------


def load_characters():
    for path in (CHARACTERS, FIRST_CHARACTERS):
        try:
            return json.loads(path.read_text("utf-8-sig"))
        except FileNotFoundError:
            continue
        except ValueError:
            raise Problem(say("characters_damaged", file=path.name))
    return []


def save_characters(characters):
    lines = ",\n".join("  " + json.dumps(c, ensure_ascii=False) for c in characters)
    partial = CHARACTERS.with_name(CHARACTERS.name + ".part")
    try:
        partial.write_text(f"[\n{lines}\n]\n", "utf-8")
        partial.replace(CHARACTERS)
    except OSError as error:
        raise Problem(say("characters_not_saved", error=error))


def choose(characters):
    print(f"{say('which_character')}\n")
    for n, c in enumerate(characters, 1):
        print(f"  {n}. {c['name']}")
    print(f"  0. {say('new_character')}")
    while True:
        answer = input(f"\n{say('type_number')}").strip()
        if answer.isdecimal() and int(answer) <= len(characters):
            break
        print(say("no_such_choice"))
    if int(answer):
        return characters[int(answer) - 1]
    print(f"\n{say('first_video')}")
    while True:
        name = input(say("character_name")).strip()
        if name and all(c["name"] != name for c in characters):
            return {"name": name}
        print(say("bad_name"))


def new_crop(boxes, w, h):
    """A crop around the character with room to move, and 1.25% free under the feet."""
    x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
    x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
    tall = y1 - y0
    bottom = min(h, y1 + round(tall * 0.0145))
    top = max(0, y0 - round(tall * 0.14))
    middle = (x0 + x1) / 2
    half = min(max((x1 - x0) / 2 + tall * 0.1, tall * 0.58), middle, w - middle)
    left, right = round(middle - half), round(middle + half)
    cw, ch = (right - left) // 2 * 2, (bottom - top) // 2 * 2
    return [left, bottom - ch, cw, ch]


def finished_size(crop):
    """The size of a character's videos. Older versions stored one, which is ignored."""
    _, _, w, h = crop
    shrink = min(1, MAX_SIDE / max(w, h))
    return tuple(max(2, round(v * shrink / 2) * 2) for v in (w, h))


def crop_for(character, w, h):
    """The character's crop, scaled when the video is larger or smaller than the first one."""
    sw, sh = character["source"]
    if abs(w / h - sw / sh) > 0.02 * sw / sh:
        raise Problem(say(
            "other_shape", size=f"{w}x{h}", character=character["name"], known_size=f"{sw}x{sh}",
        ))
    x, y, cw, ch = character["crop"]
    left, top = round(x * w / sw), round(y * h / sh)
    right, bottom = min(w, round((x + cw) * w / sw)), min(h, round((y + ch) * h / sh))
    return (left, top, right - left, bottom - top), finished_size(character["crop"])


# ---------- one video ----------


def free_name(path):
    result, n = path.with_name(f"{path.stem}-transparent.webm"), 2
    while result.exists():
        result, n = path.with_name(f"{path.stem}-transparent-{n}.webm"), n + 1
    return result


def open_source(path):
    """The video or the pictures at this path, and the colour of the green background."""
    if not path.is_file():
        raise Problem(say("file_missing"))
    kind = path.suffix.lower()
    if kind != ".json" and kind not in VIDEOS:
        raise Problem(say("not_a_video"))
    source = Pictures(path) if kind == ".json" else Video(path)
    first = source.first()
    if first is None:
        raise Problem(say("empty_video"))
    background, even = keyer.background_of(first)
    if keyer.greenness(background) < 90 or even < 0.6:
        raise Problem(say(
            "pictures_not_green" if kind == ".json" else "video_not_green",
            color=", ".join(str(int(v)) for v in background),
        ))
    return source, background


def measure(path, name, pool, ahead, report, patches=()):
    """A new character whose size and place come from this video."""
    source, background = open_source(path)
    w, h = source.width, source.height
    jobs = (
        (keyer.covered(f, patches, number, background), background)
        for number, f in enumerate(source.frames(), 1)
    )
    boxes = []
    for count, box in enumerate(in_order(pool, _bounds, jobs, ahead), 1):
        if box:
            boxes.append(box)
        if count % 5 == 0:
            report.progress("measure", count, source.total)
    if not boxes:
        raise Problem(say("no_character"))
    return {"name": name, "source": [w, h], "crop": new_crop(boxes, w, h)}


def read_look(values):
    """The settings that a program sent, with the usual value for each one that is missing."""
    try:
        numbers = {
            name: min(max(float(values[name]), low), high)
            for name, (low, high) in keyer.LIMITS.items()
            if name in values
        }
        return keyer.Look(**numbers, watermarks=values.get("watermarks", True) is not False)
    except (TypeError, ValueError, AttributeError) as error:
        raise Problem(say("look_unreadable")) from error


def read_spot(value):
    points = {int(frame): (float(x), float(y)) for frame, x, y in value["points"]}
    if not np.isfinite([*points.values()]).all():
        raise ValueError("not a place")
    return keyer.Spot(
        read_color(value["target"]), float(value["tolerance"]), points, read_color(value.get("color"))
    )


def read_brush(value):
    strokes = []
    for stroke in value["strokes"]:
        points = tuple((float(x), float(y)) for x, y in stroke["points"])
        size = float(stroke["size"])
        if not points or not np.isfinite([size, *sum(points, ())]).all():
            raise ValueError("not a line")
        strokes.append(keyer.Stroke(int(stroke["frame"]), size, stroke.get("erase") is True, points))
    return keyer.Brush(tuple(strokes), read_color(value.get("color")))


def read_color(value):
    if value is None:
        return None
    red, green, blue = (min(max(int(part), 0), 255) for part in value)
    return red, green, blue


def read_patch(value):
    if value["shape"] == "spot":
        return read_spot(value)
    if value["shape"] == "brush":
        return read_brush(value)
    if value["shape"] not in ("rectangle", "ellipse"):
        raise ValueError("unknown shape")
    box = tuple(float(value[name]) for name in ("x", "y", "width", "height"))
    if not np.isfinite(box).all():
        raise ValueError("not a box")
    color, spans = read_color(value.get("color")), value.get("frames")
    if spans is not None:
        spans = tuple((int(first), int(last)) for first, last in spans)
    return keyer.Patch(value["shape"] == "ellipse", box, color, spans)


def read_patches(request):
    return tuple(read_patch(value) for value in request.get("patches", []))


def read_looks(request):
    """The settings for all frames, the frames, counted from 1, that have their own, and the patches."""
    own = {int(entry["frame"]): read_look(entry["settings"]) for entry in request.get("frames", [])}
    return read_look(request["convert"]), own, read_patches(request)


# How many frames before a spot are read at a time.
STEP_BACK = 24


def follow(source, number, frame, request):
    """Finds the spot at a place of this frame, and the same one in the frames around it."""
    x, y, tolerance = (float(request[name]) for name in ("x", "y", "tolerance"))
    target = request.get("target")
    if target is None:
        target = [int(v) for v in frame[keyer.pixel_at(frame, x, y)]]
    target = read_color(target)
    found = keyer.spot_at(frame, x, y, target, tolerance)
    if not found:
        return {"points": [], "target": target, "large": found is False}
    points = {number: keyer.point_in(found, frame.shape)}

    def go_on(spot, numbered):
        for n, other in numbered:
            spot = keyer.next_spot(other, spot, target, tolerance)
            if spot is None:
                return None
            points[n] = keyer.point_in(spot, other.shape)
        return spot

    if request.get("single") is not True:
        last = source.total or number + 10_000
        if number < last:
            go_on(found, enumerate(source.span(number + 1, last), number + 1))
        spot, end = found, number - 1
        while spot is not None and end >= 1:
            start = max(1, end - STEP_BACK + 1)
            numbered = [*enumerate(source.span(start, end), start)]
            spot, end = go_on(spot, reversed(numbered)), start - 1
    listed = [[n, round(px, 6), round(py, 6)] for n, (px, py) in sorted(points.items())]
    return {"points": listed, "target": target, "large": False}


def adjust(path, character, report):
    """Shows single frames to the program until it has decided on the settings.

    Returns None when the program goes away instead.
    """
    source, background = open_source(path)
    crop, size = crop_for(character, source.width, source.height)
    x, y, w, h = crop
    report.send(
        "adjust",
        total=source.total or sum(1 for _ in source.frames()),
        crop=[x / source.width, y / source.height, w / source.width, h / source.height],
        background=[int(v) for v in background.round()],
        spots=True,
        brush=True,
    )
    number, frame = None, None
    for line in sys.stdin.buffer:
        try:
            request = json.loads(line)
            if "convert" in request:
                return read_looks(request)
            if "follow" in request:
                wanted = max(1, int(request["follow"]))
                if wanted != number:
                    number, frame = wanted, source.frame(wanted)
                report.send("followed", **follow(source, wanted, frame, request))
                continue
            wanted, output = max(1, int(request["preview"])), Path(request["output"])
            look, patches = read_look(request.get("settings", {})), read_patches(request)
            is_original = request.get("original") is True
        except (KeyError, TypeError, ValueError) as error:
            raise Problem(say("look_unreadable")) from error
        if wanted != number:
            number, frame = wanted, source.frame(wanted)
        patched = keyer.covered(frame, patches, wanted, background)
        if is_original:
            picture = Image.fromarray(patched[y : y + h, x : x + w]).resize(size, Image.LANCZOS)
        else:
            picture = Image.fromarray(keyer.cut_out(patched, background, crop, size, look)[0])
        try:
            picture.save(output, "PNG", compress_level=1)
        except OSError as error:
            raise Problem(say("save_failed")) from error
        report.send("preview", frame=wanted)
    return None


def convert(
    path, result, character, pool, ahead, report, look=keyer.DEFAULT_LOOK, own={}, patches=()
):
    source, background = open_source(path)
    rate = source.rate
    crop, size = crop_for(character, source.width, source.height)

    partial = result.with_name(result.name + ".part")
    out = writer(partial, size, rate)
    cut_at, faint, count, start = {}, [], 0, time.monotonic()
    try:
        jobs = (
            (
                keyer.covered(f, patches, number, background),
                background, crop, size, own.get(number, look),
            )
            for number, f in enumerate(source.frames(), 1)
        )
        for picture, touches, share in in_order(pool, _cut, jobs, ahead):
            try:
                out.stdin.write(picture.tobytes())
            except OSError as error:
                raise Problem(say("save_failed")) from error
            count += 1
            faint.append(share)
            for side in touches:
                cut_at.setdefault(side, count)
            if count % 5 == 0:
                report.progress("convert", count, source.total)
        try:
            out.stdin.close()
            if out.wait() or not count:
                raise Problem(say("save_failed"))
            partial.replace(result)
        except OSError as error:
            raise Problem(say("save_failed")) from error
    finally:
        if out.poll() is None:
            out.kill()
            out.wait()
        partial.unlink(missing_ok=True)

    num, den = map(int, rate.split("/"))
    report.done(result, count, time.monotonic() - start)
    for side, n in cut_at.items():
        report.warning(say("leaves_crop", seconds=f"{(n - 1) * den / num:.1f}", side=say(side)))
    if np.mean(faint) > 0.01:
        report.warning(say("greenish_character"))


def ask_for_files():
    print(say("drop_videos"))
    line = input().strip()
    return [a or b for a, b in re.findall(r'"([^"]+)"|(\S+)', line)] if '"' in line else [line]


def ask_for_shrink():
    _, most = keyer.LIMITS["shrink"]
    while True:
        answer = input(f"\n{say('shrink', most=most)}").strip() or "0"
        if answer.isdecimal() and int(answer) <= most:
            return int(answer)
        print(say("bad_number"))


def workers():
    # reading and encoding need a processor too
    return max(1, min(8, (os.cpu_count() or 2) - 1))


def leave_interrupts():
    signal.signal(signal.SIGINT, signal.SIG_IGN)


def new_pool(count):
    """Helper processes that leave Ctrl+C to this one, which ends them.

    They would show errors otherwise, and be replaced while this one is ending.
    """
    # New processes take this over, so it also works before they run any code of their own.
    if os.name == "nt":
        ctypes.windll.kernel32.SetConsoleCtrlHandler(None, True)
    else:
        before = signal.signal(signal.SIGINT, signal.SIG_IGN)
    try:
        return mp.get_context("spawn").Pool(count, leave_interrupts)
    finally:
        if os.name == "nt":
            ctypes.windll.kernel32.SetConsoleCtrlHandler(None, False)
        else:
            signal.signal(signal.SIGINT, before)


def run_for_program(arguments):
    """Converts one video for another program. See interface.md."""
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument("--events", action="store_true", required=True)
    who = parser.add_mutually_exclusive_group(required=True)
    who.add_argument("--character")
    who.add_argument("--new-character")
    parser.add_argument("--measure", type=Path)
    parser.add_argument("--replace", action="store_true")
    parser.add_argument("--adjust", action="store_true")
    parser.add_argument("--output", type=Path, required=True)
    # Older programs do not say it, and those speak Chinese.
    parser.add_argument("--language", choices=LANGUAGES, default="zh-Hant")
    parser.add_argument("video", type=Path)
    options = parser.parse_args(arguments)
    use_language(options.language)

    report = Events()
    try:
        characters = load_characters()
        name = (options.character or options.new_character or "").strip()
        known = next((c for c in characters if c["name"] == name), None)
        if options.character is not None and known is None:
            report.send("unknown-character", known=[c["name"] for c in characters])
            return 1
        if options.new_character is not None:
            if not name:
                raise Problem(say("empty_name"))
            if known is not None and not options.replace:
                report.send("known-character")
                return 1
        count = workers()
        with new_pool(count) as pool:
            character = known
            if options.new_character is not None:
                source = options.measure or options.video
                character = measure(source, name, pool, count * 2, report)
            looks, patches = (), ()
            if options.adjust:
                looks = adjust(options.video, character, report)
                if looks is None:
                    return 1
                *_, patches = looks
            if patches and options.new_character is not None and source == options.video:
                # What is covered now was measured as a part of the character.
                character = measure(source, name, pool, count * 2, report, patches)
            convert(options.video, options.output, character, pool, count * 2, report, *looks)
        if character is not known:
            save_characters([c for c in characters if c is not known] + [character])
        report.send("finished")
        return 0
    except Problem as problem:
        report.send("problem", text=str(problem))
        return 1


def main():
    print(f"{say('title')}\n")
    paths = [Path(a).absolute() for a in (sys.argv[1:] or ask_for_files()) if a]
    if not paths:
        raise Problem(say("no_videos"))
    characters = load_characters()
    character = choose(characters)
    look = keyer.Look(shrink=ask_for_shrink())
    count, report = workers(), Console()
    failed = Counter()
    with new_pool(count) as pool:
        for path in paths:
            print(f"\n{path.name}")
            try:
                is_new = "crop" not in character
                if is_new:
                    # known only for this run until the video is finished
                    measured = measure(path, character["name"], pool, count * 2, report)
                convert(
                    path, free_name(path), measured if is_new else character,
                    pool, count * 2, report, look,
                )
            except Problem as problem:
                print(f"\n  {say('failed', problem=problem)}")
                failed["n"] += 1
                continue
            if is_new:
                character = measured
                characters.append(character)
                save_characters(characters)
                print(f"  {say('remembered', character=character['name'])}")
    print(f"\n{say('all_done', good=len(paths) - failed['n'], bad=failed['n'])}")
    return 1 if failed else 0


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(errors="replace")
    lock.hold()
    use_chosen_language()
    try:
        code = run_for_program(sys.argv[1:]) if "--events" in sys.argv[1:2] else main()
    except Problem as problem:
        print(f"\n{say('failed', problem=problem)}")
        code = 1
    except (KeyboardInterrupt, EOFError):
        print(f"\n{say('cancelled')}")
        code = 1
    except Exception:
        traceback.print_exc()
        print(f"\n{say('crashed')}")
        code = 1
    sys.exit(code)
